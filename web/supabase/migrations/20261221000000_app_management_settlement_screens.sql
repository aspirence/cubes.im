-- -----------------------------------------------------------------------------
-- Settlements: Loan & Advance, Arrears, Gratuity.
--
-- The three screens ask the same three questions about three kinds of money
-- that sit between an employer and an employee: how much went on the books,
-- how much has actually moved, and what is still owed. The tables for loans
-- and arrears were laid down with the module; what they were missing is the
-- middle number. A column holding a total "recovered" or "paid" is a figure
-- nobody can check: the screens here have to show which payments add up to it,
-- and an employee asking where their money went deserves the list, not a sum.
-- -----------------------------------------------------------------------------


-- -----------------------------------------------------------------------------
-- 1. Loan recoveries, one row each.
--
-- "Total Debit" on the list is the sum of these. Keeping each recovery means
-- a loan can be followed month by month, a wrong one can be removed without
-- re-deriving the rest, and nothing has to be trusted on its own say-so.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_loan_debits (
    id         uuid default gen_random_uuid() not null,
    team_id    uuid not null,
    loan_id    uuid not null,
    amount     numeric not null default 0,
    paid_on    date not null default current_date,
    note       text not null default '',
    created_at timestamptz not null default now(),
    constraint app_management_loan_debits_pk primary key (id),
    constraint app_management_loan_debits_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_loan_debits_loan_fk
        foreign key (loan_id) references public.app_management_loans (id)
        on delete cascade,
    -- A recovery of nothing is not a recovery, and a negative one is a second
    -- loan wearing the first one's name.
    constraint app_management_loan_debits_amount_check check (amount > 0)
);

create index if not exists app_management_loan_debits_loan_idx
    on public.app_management_loan_debits (loan_id);


-- -----------------------------------------------------------------------------
-- 2. A loan is open until it is settled.
--
-- The list opens on the open ones, because that is the question a recovery
-- run asks. A closed loan is history, and history is read on purpose.
-- -----------------------------------------------------------------------------
alter table public.app_management_loans
    add column if not exists status    text not null default 'active',
    add column if not exists closed_on date;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'app_management_loans_status_check'
    ) then
        alter table public.app_management_loans
            add constraint app_management_loans_status_check
            check (status in ('active', 'closed'));
    end if;
end $$;

-- `recovered` held the same figure the debits now add up to. Two places to
-- read one number is one place to read a stale one.
alter table public.app_management_loans drop column if exists recovered;


-- -----------------------------------------------------------------------------
-- 3. Arrears already recorded what was owed and whether it was settled. What
--    was missing is when, which is the one thing a person chasing an arrear
--    actually wants to be told.
-- -----------------------------------------------------------------------------
alter table public.app_management_arrears
    add column if not exists paid_on date;


-- -----------------------------------------------------------------------------
-- 4. Gratuity, entry by entry.
--
-- `as_of` is the date the amount was worked out to, which is what makes an
-- entry checkable a year later — gratuity accrues with service, so the figure
-- means nothing without the date it was calculated against.
--
-- An entry is settled whole. A part payment is a second entry, so that every
-- row on the screen is a figure somebody can be handed and shown the working
-- for, rather than a running balance that has been edited in place.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_gratuity (
    id          uuid default gen_random_uuid() not null,
    team_id     uuid not null,
    employee_id uuid not null,
    amount      numeric not null default 0,
    as_of       date not null default current_date,
    status      text not null default 'pending',
    paid_on     date,
    note        text not null default '',
    created_at  timestamptz not null default now(),
    constraint app_management_gratuity_pk primary key (id),
    constraint app_management_gratuity_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_gratuity_employee_fk
        foreign key (employee_id) references public.app_management_employees (id)
        on delete cascade,
    constraint app_management_gratuity_status_check
        check (status in ('pending', 'paid')),
    -- Paid means paid on a day. A settled entry with no date cannot be
    -- reconciled against a bank statement, which is the only place the money
    -- can be proved to have left.
    constraint app_management_gratuity_paid_on_check
        check ((status = 'paid') = (paid_on is not null))
);

create index if not exists app_management_gratuity_employee_idx
    on public.app_management_gratuity (employee_id);


-- -----------------------------------------------------------------------------
-- 5. Same access as the rest of the module: a member of the team may read,
--    only an admin may write. Settlements are money.
-- -----------------------------------------------------------------------------
do $$
declare
    t text;
    admin_write_tables text[] := array[
        'app_management_gratuity',
        'app_management_loan_debits'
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
