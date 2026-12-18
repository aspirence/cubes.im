-- Refer & Earn.
--
-- Three tables behind one screen: the leads a team has passed on, the money
-- that has moved in and out of their referral wallet, and the requests to take
-- that money out to a bank.
--
-- The wallet keeps no balance column on purpose. A balance is the sum of its
-- movements, and a stored total is a second place to read one number — the
-- place that goes stale the first time a wrongly-credited referral is undone.
-- Same reasoning as app_management_loan_debits in the settlements migration.

-- -----------------------------------------------------------------------------
-- 1. The leads themselves.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_referrals (
    id             uuid not null default gen_random_uuid(),
    team_id        uuid not null,
    business_name  text not null,
    owner_name     text not null default '',
    mobile         text not null default '',
    email          text not null default '',
    -- new        — passed on, nobody has called yet
    -- contacted  — our side has reached them
    -- purchased  — they bought, and the cashback is owed
    -- lost       — they said no
    status         text not null default 'new',
    -- What this lead earned. Zero until they purchase; held per lead rather
    -- than taken from one constant so a changed reward does not rewrite what
    -- somebody was already promised.
    cashback       numeric not null default 0,
    referred_by    text not null default '',
    referred_on    date not null default current_date,
    note           text not null default '',
    created_at     timestamptz not null default now(),
    constraint app_management_referrals_pk primary key (id),
    constraint app_management_referrals_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_referrals_status_check
        check (status in ('new', 'contacted', 'purchased', 'lost')),
    constraint app_management_referrals_cashback_check
        check (cashback >= 0),
    -- Cashback is earned by purchasing. Anything else carrying a figure is a
    -- payment nobody can point at a sale for.
    constraint app_management_referrals_earned_check
        check (cashback = 0 or status = 'purchased')
);

create index if not exists app_management_referrals_team_idx
    on public.app_management_referrals (team_id, referred_on desc);


-- -----------------------------------------------------------------------------
-- 2. Every movement of the wallet, one row apiece.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_referral_wallet (
    id          uuid not null default gen_random_uuid(),
    team_id     uuid not null,
    -- credit — cashback earned; debit — money taken out to a bank
    kind        text not null,
    amount      numeric not null,
    description text not null default '',
    reference   text not null default '',
    -- The lead this credit came from, where there is one. Null for an
    -- adjustment or a withdrawal.
    referral_id uuid,
    created_at  timestamptz not null default now(),
    constraint app_management_referral_wallet_pk primary key (id),
    constraint app_management_referral_wallet_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_referral_wallet_referral_fk
        foreign key (referral_id) references public.app_management_referrals (id)
        on delete set null,
    constraint app_management_referral_wallet_kind_check
        check (kind in ('credit', 'debit')),
    constraint app_management_referral_wallet_amount_check
        check (amount > 0)
);

create index if not exists app_management_referral_wallet_team_idx
    on public.app_management_referral_wallet (team_id, created_at desc);


-- -----------------------------------------------------------------------------
-- 3. Requests to take the money out.
-- -----------------------------------------------------------------------------
create table if not exists public.app_management_referral_withdrawals (
    id           uuid not null default gen_random_uuid(),
    team_id      uuid not null,
    amount       numeric not null,
    -- pending — asked for; processing — being paid; paid — gone; rejected
    status       text not null default 'pending',
    requested_by text not null default '',
    -- The bank's own reference once it has paid.
    utr          text not null default '',
    remarks      text not null default '',
    processed_on date,
    created_at   timestamptz not null default now(),
    constraint app_management_referral_withdrawals_pk primary key (id),
    constraint app_management_referral_withdrawals_team_fk
        foreign key (team_id) references public.teams (id) on delete cascade,
    constraint app_management_referral_withdrawals_status_check
        check (status in ('pending', 'processing', 'paid', 'rejected')),
    constraint app_management_referral_withdrawals_amount_check
        check (amount > 0),
    -- A request that is still open has not been dealt with, so it cannot carry
    -- the day it was dealt with.
    constraint app_management_referral_withdrawals_processed_check
        check ((status in ('paid', 'rejected')) = (processed_on is not null))
);

create index if not exists app_management_referral_withdrawals_team_idx
    on public.app_management_referral_withdrawals (team_id, created_at desc);


-- -----------------------------------------------------------------------------
-- 4. Same access as the rest of the module: a member of the team may read,
--    only an admin may write. This is money leaving for somebody's bank.
-- -----------------------------------------------------------------------------
do $$
declare
    t text;
    admin_write_tables text[] := array[
        'app_management_referrals',
        'app_management_referral_wallet',
        'app_management_referral_withdrawals'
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
