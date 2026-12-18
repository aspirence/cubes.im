-- =============================================================================
-- Management — har device ka apna push token.
--
-- Machine ke paas koi Supabase session nahi hota: wo bas ek URL par POST karti
-- hai. Usko pehchanne ke liye har device ka ek token hota hai, aur yahan sirf
-- uska SHA-256 hash rakha jata hai — raw token sirf ek baar, banate waqt,
-- screen par dikhta hai (wahi tarika jo attendance webhooks ka hai).
--
-- Hash khali ('') ka matlab: is device ka token abhi bana hi nahi, yani wo
-- punch post nahi kar sakta.
-- =============================================================================

alter table public.app_management_devices
    add column if not exists push_token_hash text not null default '',
    add column if not exists push_token_set_at timestamptz;

-- Punch aate waqt lookup hash se hota hai, device id se nahi — isliye index.
-- Partial, kyunki jin devices ka token nahi bana unka khali hash dhoondhna
-- kabhi nahi hai, aur unhe index me rakhna sirf jagah lena hai.
create index if not exists app_management_devices_push_token_idx
    on public.app_management_devices (push_token_hash)
    where push_token_hash <> '';
