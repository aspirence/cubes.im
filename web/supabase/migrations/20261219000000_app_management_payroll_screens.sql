-- =============================================================================
-- Management — what the five Payroll screens need.
--
-- Payroll already knew how to work out a payslip. What it did not know is the
-- shape the screens show it in: that a group is a *kind* of payroll and not
-- just a set of rates, that a run belongs to one group rather than to the
-- whole team, that a finalised month is later paid (a separate day, a separate
-- amount), and that an attendance day can be marked leave-without-pay.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. An attendance day can be leave without pay
--
-- "A" and "LWP" look alike on a sheet and settle nothing alike: absent is
-- unexplained and argued about, LWP is agreed in advance and simply unpaid.
-- Collapsing them into one code would throw away the half of the distinction
-- that payroll and HR each care about.
-- -----------------------------------------------------------------------------
alter table public.app_management_attendance_overrides
    drop constraint if exists app_management_attendance_overrides_status_check;
alter table public.app_management_attendance_overrides
    add constraint app_management_attendance_overrides_status_check
    check (status in ('P', 'HD', 'A', 'L', 'LWP', 'WO', 'H'));


-- -----------------------------------------------------------------------------
-- 2. A payroll group is a kind of payroll, not only a set of rates
--
-- Attendo calls this the payroll module, and it decides what the run even
-- means: a monthly group is paid on days, an hourly group on hours, and a
-- compliance group carries PF and PT where the plain monthly one does not.
-- Assign Payroll Group asks for the type first and the group second, so the
-- type has to live on the group.
-- -----------------------------------------------------------------------------
alter table public.app_management_payroll_groups
    add column if not exists payroll_type text not null default 'monthly';
alter table public.app_management_payroll_groups
    drop constraint if exists app_management_payroll_groups_type_check;
alter table public.app_management_payroll_groups
    add constraint app_management_payroll_groups_type_check
    check (payroll_type in ('monthly', 'monthly-compliance', 'hourly'));

-- Shipped with the module rather than made by this team. A default group may
-- be edited but not deleted: people are already paid under it, and a payslip
-- that points at nothing cannot be explained a year later.
alter table public.app_management_payroll_groups
    add column if not exists is_default boolean not null default false;

alter table public.app_management_payroll_groups
    add column if not exists updated_at timestamptz not null default now();

-- What an hourly group pays per hour. Null everywhere else, because a monthly
-- group having an hourly rate of zero would read as "this job is worth 0".
alter table public.app_management_payroll_groups
    add column if not exists hourly_rate numeric;
alter table public.app_management_payroll_groups
    drop constraint if exists app_management_payroll_groups_hourly_check;
alter table public.app_management_payroll_groups
    add constraint app_management_payroll_groups_hourly_check
    check (hourly_rate is null or hourly_rate >= 0);

-- The three groups the product starts with, for teams already using the
-- module. Only where the team has none of its own: a team that has already
-- built its payroll should not find three strangers in the list.
insert into public.app_management_payroll_groups
    (team_id, name, payroll_type, is_default, cycle, pay_day, basic_pct,
     pf_applicable, pt_applicable)
select s.team_id, g.name, g.payroll_type, true, g.cycle, 7, 50,
       g.pf_applicable, g.pt_applicable
from public.app_management_settings s
cross join (values
    ('Monthly Payroll (No Compliance)',   'monthly',            'Monthly', false, false),
    ('Hourly Payroll',                    'hourly',             'Monthly', false, false),
    ('Monthly Payroll (With Compliance)', 'monthly-compliance', 'Monthly', true,  true)
) as g(name, payroll_type, cycle, pf_applicable, pt_applicable)
where not exists (
    select 1 from public.app_management_payroll_groups p
    where p.team_id = s.team_id
)
on conflict (team_id, name) do nothing;


-- -----------------------------------------------------------------------------
-- 3. A run belongs to a group, covers a span, and is later paid
--
-- One run per team per month was the assumption, and it is wrong the moment a
-- team runs an hourly group and a monthly one: they close on different days
-- for different people and each needs its own finalised figure.
--
-- Finalised and paid are two events, days apart. Finalised Payroll Details
-- shows both columns precisely because the gap between them is the question
-- somebody is asking.
-- -----------------------------------------------------------------------------
alter table public.app_management_payroll_runs
    add column if not exists group_id uuid;
alter table public.app_management_payroll_runs
    drop constraint if exists app_management_payroll_runs_group_fk;
alter table public.app_management_payroll_runs
    add constraint app_management_payroll_runs_group_fk
    foreign key (group_id) references public.app_management_payroll_groups (id)
    on delete set null;

-- The span actually paid for. Normally the calendar month, but a group whose
-- cycle ends on the 25th is the reason this is stored rather than derived.
alter table public.app_management_payroll_runs
    add column if not exists period_from date;
alter table public.app_management_payroll_runs
    add column if not exists period_to date;

update public.app_management_payroll_runs
   set period_from = coalesce(period_from, period_month),
       period_to   = coalesce(period_to,
                              (period_month + interval '1 month - 1 day')::date)
 where period_from is null or period_to is null;

alter table public.app_management_payroll_runs
    add column if not exists paid_amount numeric;
alter table public.app_management_payroll_runs
    add column if not exists paid_on date;
alter table public.app_management_payroll_runs
    add column if not exists paid_by uuid;
alter table public.app_management_payroll_runs
    drop constraint if exists app_management_payroll_runs_paid_by_fk;
alter table public.app_management_payroll_runs
    add constraint app_management_payroll_runs_paid_by_fk
    foreign key (paid_by) references public.users (id) on delete set null;

-- A month may now be run once per group. The old constraint said once per
-- team, which would have made the second group's run impossible to save.
alter table public.app_management_payroll_runs
    drop constraint if exists app_management_payroll_runs_month_unique;
drop index if exists public.app_management_payroll_runs_month_unique;
-- Coalesced because two nulls do not collide in a unique index, and runs made
-- before groups existed carry no group: without this they could be duplicated.
create unique index if not exists app_management_payroll_runs_group_month_unique
    on public.app_management_payroll_runs (
        team_id,
        period_month,
        coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid)
    );


-- -----------------------------------------------------------------------------
-- 4. A payslip records the days it was built from
--
-- Paid days alone cannot be argued with, because it does not say what it is
-- short of. Keeping the counts beside it means a payslip can answer "why is
-- this less than last month" without re-deriving a month of attendance that
-- has since been corrected.
-- -----------------------------------------------------------------------------
alter table public.app_management_payslips
    add column if not exists present_days numeric not null default 0;
alter table public.app_management_payslips
    add column if not exists absent_days numeric not null default 0;
alter table public.app_management_payslips
    add column if not exists lwp_days numeric not null default 0;
alter table public.app_management_payslips
    add column if not exists worked_hours numeric not null default 0;


-- -----------------------------------------------------------------------------
-- 5. RLS
--
-- No new tables, so the existing per-table policies already cover every column
-- added above. Indexes only, for the two reads these screens make most.
-- -----------------------------------------------------------------------------
create index if not exists app_management_payroll_runs_team_group_index
    on public.app_management_payroll_runs (team_id, group_id, period_month desc);

create index if not exists app_management_payroll_assignments_group_index
    on public.app_management_payroll_assignments (team_id, group_id);
