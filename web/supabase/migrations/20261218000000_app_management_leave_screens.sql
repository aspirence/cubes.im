-- Management — Leaves & Holidays, and the approval queue behind them.
--
-- Three things this adds, in order of how much they change:
--
--   1. Leave *templates*. Leave types are team-wide ("Casual Leave, 12 days"),
--      but how many days a person actually gets depends on their grade, and a
--      trainee and a head do not get the same. A template is a named bundle of
--      types-with-day-counts, and a person follows exactly one.
--
--   2. Balances and a ledger. A balance says what is left; the ledger says how
--      it got that way. Both are needed: the first answers "can I take Friday
--      off", the second answers "who gave me three extra days in March", and an
--      HR argument is never settled by the first alone.
--
--   3. Carry forward. Earned Leave is money — it is encashable and it is owed —
--      so unused EL rolls into next year instead of lapsing. Casual and Sick
--      leave lapse on 31 December, which is why this is per leave type and not
--      a team-wide switch.


-- -----------------------------------------------------------------------------
-- 1. Carry forward, on the leave type that allows it
-- -----------------------------------------------------------------------------

-- `carry_max` was 0-or-a-cap, which left no way to say "all of it carries".
-- Null now means uncapped, and the zeroes that only ever meant "carry is off"
-- are cleared so they cannot be read as "carry nothing".
alter table public.app_management_leave_types
    alter column carry_max drop not null;

update public.app_management_leave_types
   set carry_max = null
 where carry_max = 0;

alter table public.app_management_leave_types
    drop constraint if exists app_management_leave_types_carry_max_check;
alter table public.app_management_leave_types
    add constraint app_management_leave_types_carry_max_check
    check (carry_max is null or carry_max >= 0);

-- How long carried-in days survive. 0 = to the end of the year they land in;
-- 3 is the common "use it by March" rule. Only read when carry_forward is on.
alter table public.app_management_leave_types
    add column if not exists carry_expiry_months smallint not null default 0;
alter table public.app_management_leave_types
    drop constraint if exists app_management_leave_types_carry_expiry_check;
alter table public.app_management_leave_types
    add constraint app_management_leave_types_carry_expiry_check
    check (carry_expiry_months between 0 and 24);

-- Whether a leftover day can be paid out instead of taken. Encashment is the
-- other half of why EL is tracked differently from CL.
alter table public.app_management_leave_types
    add column if not exists encashable boolean not null default false;

alter table public.app_management_leave_types
    add column if not exists updated_at timestamptz not null default now();

-- Carrying forward without a cap and without an expiry is a liability that
-- grows forever. The database will not stop it, but it is worth the comment.
comment on column public.app_management_leave_types.carry_max is
    'Most days that may roll into next year. Null = no cap.';


-- -----------------------------------------------------------------------------
-- 2. Leave templates
-- -----------------------------------------------------------------------------

create table if not exists public.app_management_leave_templates (
    id         uuid default gen_random_uuid() not null,
    team_id    uuid not null,
    name       text not null,
    note       text not null default '',
    -- Seeded rather than authored. Shown as "By System" and kept undeletable,
    -- because it is what every employee falls back to.
    is_system  boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz,
    constraint app_management_leave_templates_pk primary key (id),
    constraint app_management_leave_templates_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_templates_name_unique unique (team_id, name)
);

-- One line of a template: this type, this many days. The day count lives here
-- and not on the leave type because that is the whole point of a template —
-- the same Casual Leave, twelve days for one grade and six for another.
create table if not exists public.app_management_leave_template_items (
    id            uuid default gen_random_uuid() not null,
    team_id       uuid not null,
    template_id   uuid not null,
    leave_type_id uuid not null,
    annual_days   numeric not null default 0,
    constraint app_management_leave_template_items_pk primary key (id),
    constraint app_management_leave_template_items_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_template_items_template_fk
        foreign key (template_id)
        references public.app_management_leave_templates (id) on delete cascade,
    constraint app_management_leave_template_items_type_fk
        foreign key (leave_type_id)
        references public.app_management_leave_types (id) on delete cascade,
    -- A type appears at most once in a template; twice would mean two answers
    -- to "how many days of this do I get".
    constraint app_management_leave_template_items_unique
        unique (template_id, leave_type_id),
    constraint app_management_leave_template_items_days_check
        check (annual_days >= 0 and annual_days <= 365)
);
create index if not exists app_management_leave_template_items_template_index
    on public.app_management_leave_template_items (template_id);

-- Which template an employee follows. Mirrors holiday_assignments: one row per
-- person, so assigning a second template is a move rather than an addition.
create table if not exists public.app_management_leave_assignments (
    employee_id uuid not null,
    team_id     uuid not null,
    template_id uuid not null,
    assigned_at timestamptz not null default now(),
    constraint app_management_leave_assignments_pk primary key (employee_id),
    constraint app_management_leave_assignments_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_assignments_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_leave_assignments_template_fk
        foreign key (template_id)
        references public.app_management_leave_templates (id) on delete cascade
);
create index if not exists app_management_leave_assignments_template_index
    on public.app_management_leave_assignments (template_id);


-- -----------------------------------------------------------------------------
-- 3. Balances
-- -----------------------------------------------------------------------------

-- What is left, per person per type per year.
--
-- Kept as four separate numbers rather than one "balance" because they answer
-- different questions and are written by different things: `allotted` comes
-- from the template, `carried_in` from last year's rollover, `used` from
-- approved leave, and `adjusted` from a human with a reason. Collapsing them
-- would make "why do I have 14" unanswerable.
create table if not exists public.app_management_leave_balances (
    employee_id   uuid not null,
    leave_type_id uuid not null,
    year          integer not null,
    team_id       uuid not null,
    allotted      numeric not null default 0,
    carried_in    numeric not null default 0,
    used          numeric not null default 0,
    adjusted      numeric not null default 0,
    updated_at    timestamptz not null default now(),
    constraint app_management_leave_balances_pk
        primary key (employee_id, leave_type_id, year),
    constraint app_management_leave_balances_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_balances_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_leave_balances_type_fk
        foreign key (leave_type_id)
        references public.app_management_leave_types (id) on delete cascade,
    constraint app_management_leave_balances_year_check
        check (year between 2000 and 2100),
    constraint app_management_leave_balances_nonneg_check
        check (allotted >= 0 and carried_in >= 0 and used >= 0)
);
create index if not exists app_management_leave_balances_team_year_index
    on public.app_management_leave_balances (team_id, year);

-- Every movement, so a balance can be explained line by line.
create table if not exists public.app_management_leave_ledger (
    id            uuid default gen_random_uuid() not null,
    team_id       uuid not null,
    employee_id   uuid not null,
    leave_type_id uuid not null,
    year          integer not null,
    -- Signed: +2 granted, -1 taken. Reading the column sums to the balance.
    days          numeric not null,
    kind          text not null,
    note          text not null default '',
    happened_at   timestamptz not null default now(),
    actor_id      uuid,
    constraint app_management_leave_ledger_pk primary key (id),
    constraint app_management_leave_ledger_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_leave_ledger_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_leave_ledger_type_fk
        foreign key (leave_type_id)
        references public.app_management_leave_types (id) on delete cascade,
    constraint app_management_leave_ledger_actor_fk
        foreign key (actor_id) references public.users (id) on delete set null,
    constraint app_management_leave_ledger_kind_check
        check (kind in ('allot', 'carry-forward', 'lapse', 'taken',
                        'adjustment', 'encashment'))
);
create index if not exists app_management_leave_ledger_person_index
    on public.app_management_leave_ledger (employee_id, leave_type_id, year);


-- -----------------------------------------------------------------------------
-- 4. The approval queue gains the columns the screen shows
-- -----------------------------------------------------------------------------

-- Where the request came in from. Worth recording because a mobile punch
-- regularisation and one an admin typed carry different weight in a dispute.
alter table public.app_management_approvals
    add column if not exists mode text not null default 'web';
alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_mode_check;
alter table public.app_management_approvals
    add constraint app_management_approvals_mode_check
    check (mode in ('web', 'mobile', 'admin', 'biometric'));

-- Two-level approval: a manager, then HR. `status` stays the final verdict, so
-- a reader who does not care about the levels can ignore these.
alter table public.app_management_approvals
    add column if not exists l1_status text not null default 'pending';
alter table public.app_management_approvals
    add column if not exists l1_by uuid;
alter table public.app_management_approvals
    add column if not exists l1_at timestamptz;
alter table public.app_management_approvals
    add column if not exists l2_status text not null default 'pending';
alter table public.app_management_approvals
    add column if not exists l2_by uuid;
alter table public.app_management_approvals
    add column if not exists l2_at timestamptz;

alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_l1_check;
alter table public.app_management_approvals
    add constraint app_management_approvals_l1_check
    check (l1_status in ('pending', 'approved', 'rejected', 'skipped'));
alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_l2_check;
alter table public.app_management_approvals
    add constraint app_management_approvals_l2_check
    check (l2_status in ('pending', 'approved', 'rejected', 'skipped'));

alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_l1_by_fk;
alter table public.app_management_approvals
    add constraint app_management_approvals_l1_by_fk
    foreign key (l1_by) references public.users (id) on delete set null;
alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_l2_by_fk;
alter table public.app_management_approvals
    add constraint app_management_approvals_l2_by_fk
    foreign key (l2_by) references public.users (id) on delete set null;

-- What the request is actually about. Nullable because a regularisation or an
-- advance has no leave type and no span.
alter table public.app_management_approvals
    add column if not exists leave_type_id uuid;
alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_leave_type_fk;
alter table public.app_management_approvals
    add constraint app_management_approvals_leave_type_fk
    foreign key (leave_type_id) references public.app_management_leave_types (id)
    on delete set null;

alter table public.app_management_approvals
    add column if not exists from_date date;
alter table public.app_management_approvals
    add column if not exists to_date date;
alter table public.app_management_approvals
    add column if not exists days numeric;
alter table public.app_management_approvals
    add column if not exists reason text not null default '';

alter table public.app_management_approvals
    drop constraint if exists app_management_approvals_span_check;
alter table public.app_management_approvals
    add constraint app_management_approvals_span_check
    check (from_date is null or to_date is null or to_date >= from_date);

create index if not exists app_management_approvals_raised_index
    on public.app_management_approvals (team_id, raised_at desc);

alter table public.app_management_holiday_templates
    add column if not exists updated_at timestamptz;


-- -----------------------------------------------------------------------------
-- 5. RLS — read for the team, write for its admins, same as every table here
-- -----------------------------------------------------------------------------

do $$
declare
    t text;
begin
    foreach t in array array[
        'app_management_leave_templates',
        'app_management_leave_template_items',
        'app_management_leave_assignments',
        'app_management_leave_balances',
        'app_management_leave_ledger'
    ]
    loop
        execute format('alter table public.%I enable row level security', t);
        execute format('drop policy if exists %I on public.%I', t || '_select', t);
        execute format(
            'create policy %I on public.%I for select to authenticated using (public.is_team_member(team_id))',
            t || '_select', t);
        execute format('drop policy if exists %I on public.%I', t || '_write', t);
        execute format(
            'create policy %I on public.%I for all to authenticated using (public.is_team_admin(team_id)) with check (public.is_team_admin(team_id))',
            t || '_write', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('grant all on public.%I to service_role', t);
        execute format('revoke all on public.%I from anon', t);
    end loop;
end
$$;
