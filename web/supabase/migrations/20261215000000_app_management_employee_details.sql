-- =============================================================================
-- Management — employee status and the full employee record
--
-- Two things the first migration left out:
--
-- 1. A leaver is not the same as someone switched off. `active boolean` could
--    only say "counts today / does not", which loses the reason — and the
--    reason is what payroll, full-and-final settlement and the leaver reports
--    all need. This replaces it with a four-state `status` and keeps `active`
--    as a generated column so every existing query, filter and index that
--    reads it still works, with no second place to keep in step.
--
-- 2. Everything the joining form asks for beyond a name and a code — salary
--    structure, bank account, documents, next of kin, personal details and a
--    reference. These live in their own table rather than on the employee row
--    because the register lists a hundred people at a time and needs nine
--    columns of them; it should not drag fifty more down the wire to do it.
--    The detail row is fetched only when someone opens a person.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Employment status
-- -----------------------------------------------------------------------------

alter table public.app_management_employees
    add column if not exists status text not null default 'active';

-- Carry the old boolean across before it stops being a stored value.
update public.app_management_employees
   set status = case when active then 'active' else 'inactive' end;

alter table public.app_management_employees
    drop constraint if exists app_management_employees_status_check;
alter table public.app_management_employees
    add constraint app_management_employees_status_check
    check (status in ('active', 'inactive', 'left', 'terminated'));

-- `active` becomes a view onto `status` rather than a field of its own. The
-- index below depends on it, so it has to go first and come back after.
drop index if exists public.app_management_employees_team_index;
alter table public.app_management_employees drop column if exists active;
alter table public.app_management_employees
    add column active boolean
    generated always as (status = 'active') stored;
create index if not exists app_management_employees_team_index
    on public.app_management_employees (team_id) where active;

-- When someone leaves, the date is the thing every settlement is counted from.
alter table public.app_management_employees
    add column if not exists exit_date date;
alter table public.app_management_employees
    add column if not exists exit_reason text not null default '';


-- -----------------------------------------------------------------------------
-- 2. The rest of the employee record
--
-- One row per person, created the first time someone fills any section in. All
-- text columns default to '' rather than allowing null: a half-filled joining
-- form is the normal state for weeks, and "not filled in yet" and "filled in
-- as empty" are not worth distinguishing on a form field. Dates and the two
-- numeric amounts stay nullable, because zero is a real answer there and
-- "no date" is not the same as any date.
-- -----------------------------------------------------------------------------

create table if not exists public.app_management_employee_details (
    employee_id uuid not null,
    team_id     uuid not null,

    /* -- Basic details ------------------------------------------------------
       The work-identity fields that did not fit on the employee row. Name,
       code, designation, department, branch, shift, joining date, mobile and
       email are on `app_management_employees` and stay there — the register
       lists them. */
    employment_type   text not null default 'full-time',
    reporting_manager text not null default '',
    work_location     text not null default '',
    official_email    text not null default '',
    confirmation_date date,

    /* -- Salary details -----------------------------------------------------
       Monthly gross (`ctc`) lives on the employee row because payroll reads it
       for everyone at once. What sits here is how that gross is split and
       which statutory deductions apply to this one person — the payroll group
       sets the team default, and these override it for anyone who differs. */
    salary_mode       text not null default 'bank',
    basic_pct         numeric,
    hra_pct           numeric,
    conveyance        numeric not null default 0,
    medical_allowance numeric not null default 0,
    special_allowance numeric not null default 0,
    pf_applicable     boolean not null default false,
    pf_number         text not null default '',
    uan               text not null default '',
    esi_applicable    boolean not null default false,
    esi_number        text not null default '',
    pt_applicable     boolean not null default false,

    /* -- Bank details -------------------------------------------------------
       Where the salary actually goes. `account_name` is separate from the
       employee's name on purpose: a joint or differently-spelled account name
       is the usual reason a bank transfer bounces. */
    bank_name      text not null default '',
    bank_branch    text not null default '',
    account_name   text not null default '',
    account_number text not null default '',
    ifsc           text not null default '',
    upi_id         text not null default '',

    /* -- Legal documents ----------------------------------------------------
       Aadhaar is deliberately stored as the last four digits only. Holding the
       full twelve turns this table into something the Aadhaar Act governs, and
       nothing this app does needs more than enough digits to tell two people's
       documents apart. */
    pan             text not null default '',
    aadhaar_last4   text not null default '',
    passport_number text not null default '',
    driving_licence text not null default '',
    contract_end    date,
    document_remark text not null default '',

    /* -- Emergency contact information -------------------------------------- */
    emergency_name       text not null default '',
    emergency_relation   text not null default '',
    emergency_mobile     text not null default '',
    emergency_alt_mobile text not null default '',
    emergency_address    text not null default '',

    /* -- Personal information ----------------------------------------------- */
    gender            text not null default '',
    dob               date,
    blood_group       text not null default '',
    marital_status    text not null default '',
    father_name       text not null default '',
    mother_name       text not null default '',
    spouse_name       text not null default '',
    personal_email    text not null default '',
    current_address   text not null default '',
    permanent_address text not null default '',

    /* -- Reference ----------------------------------------------------------
       Who vouched for this person at hiring. One is what the form asks for. */
    reference_name     text not null default '',
    reference_relation text not null default '',
    reference_company  text not null default '',
    reference_mobile   text not null default '',
    reference_email    text not null default '',
    reference_remark   text not null default '',

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),

    constraint app_management_employee_details_pk primary key (employee_id),
    constraint app_management_employee_details_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_employee_details_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_employee_details_type_check
        check (employment_type in ('full-time', 'part-time', 'intern',
                                   'contract', 'consultant')),
    constraint app_management_employee_details_mode_check
        check (salary_mode in ('bank', 'cash', 'cheque', 'upi')),
    -- Four digits or nothing. The check is what stops a full Aadhaar being
    -- pasted in and quietly kept.
    constraint app_management_employee_details_aadhaar_check
        check (aadhaar_last4 = '' or aadhaar_last4 ~ '^[0-9]{4}$'),
    constraint app_management_employee_details_pan_check
        check (pan = '' or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
    constraint app_management_employee_details_ifsc_check
        check (ifsc = '' or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
    constraint app_management_employee_details_split_check
        check ((basic_pct is null or basic_pct between 0 and 100)
           and (hra_pct is null or hra_pct between 0 and 100))
);

create index if not exists app_management_employee_details_team_index
    on public.app_management_employee_details (team_id);


-- -----------------------------------------------------------------------------
-- 3. RLS — read for members, write for admins, the same shape as every other
--    table in this module.
-- -----------------------------------------------------------------------------

alter table public.app_management_employee_details enable row level security;

drop policy if exists app_management_employee_details_select
    on public.app_management_employee_details;
create policy app_management_employee_details_select
    on public.app_management_employee_details
    for select to authenticated using (public.is_team_member(team_id));

drop policy if exists app_management_employee_details_write
    on public.app_management_employee_details;
create policy app_management_employee_details_write
    on public.app_management_employee_details
    for all to authenticated
    using (public.is_team_admin(team_id))
    with check (public.is_team_admin(team_id));

grant select, insert, update, delete
    on public.app_management_employee_details to authenticated;
grant all on public.app_management_employee_details to service_role;
revoke all on public.app_management_employee_details from anon;
