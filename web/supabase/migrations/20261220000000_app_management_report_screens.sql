-- Management — what the nine report screens needed that the schema lacked.
--
-- Only one thing, and it is a column pair: a shift's scheduled break window.
-- The Shift Wise Report prints "Break From" and "Break To" beside the shift's
-- own From and To, and `break_minutes` alone cannot fill them — forty-five
-- minutes is a length, not a time of day. Everything else the reports show is
-- already derivable from punches, overrides, approvals and the leave ledger,
-- and deriving it is what keeps a report honest when a punch lands late.

alter table public.app_management_shifts
    add column if not exists break_start time,
    add column if not exists break_end   time;

-- Both ends or neither. A window with one side open is not a window, and the
-- report would have to invent the other end to print the row.
do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'app_management_shifts_break_window_check'
    ) then
        alter table public.app_management_shifts
            add constraint app_management_shifts_break_window_check
            check ((break_start is null) = (break_end is null));
    end if;
end $$;

comment on column public.app_management_shifts.break_start is
    'Start of the shift''s scheduled break, or null when the break floats. When set, break_minutes is written from this window.';
comment on column public.app_management_shifts.break_end is
    'End of the shift''s scheduled break. Null exactly when break_start is null.';
