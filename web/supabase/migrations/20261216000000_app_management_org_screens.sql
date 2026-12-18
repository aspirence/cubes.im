-- =============================================================================
-- Management — what the four org screens need past what the module already has.
--
-- Departments and Designations are read-only shapes over tables that already
-- exist; Manage Branch and Attendance Permission are not. A branch screen that
-- shows an allowed radius and a map pin needs somewhere to keep them, and a
-- permission screen with an Auto Punch Out column needs a column to switch.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Branches gain a geofence.
--
-- Nullable coordinates on purpose: a branch with no pin is a branch nobody has
-- stood outside with a phone yet, and that is different from one pinned at
-- 0°N 0°E in the Gulf of Guinea. The radius has a default because a geofence
-- with no radius is not a geofence, and 100 m is the smallest circle a phone's
-- own accuracy can be trusted inside.
-- -----------------------------------------------------------------------------
alter table public.app_management_branches
    add column if not exists latitude numeric;
alter table public.app_management_branches
    add column if not exists longitude numeric;
alter table public.app_management_branches
    add column if not exists radius_m integer not null default 100;

alter table public.app_management_branches
    drop constraint if exists app_management_branches_lat_check;
alter table public.app_management_branches
    add constraint app_management_branches_lat_check
    check (latitude is null or latitude between -90 and 90);

alter table public.app_management_branches
    drop constraint if exists app_management_branches_lng_check;
alter table public.app_management_branches
    add constraint app_management_branches_lng_check
    check (longitude is null or longitude between -180 and 180);

-- 20 m is roughly a phone's best honest fix; 5 km is a campus, not a branch.
alter table public.app_management_branches
    drop constraint if exists app_management_branches_radius_check;
alter table public.app_management_branches
    add constraint app_management_branches_radius_check
    check (radius_m between 20 and 5000);

-- -----------------------------------------------------------------------------
-- 2. One more permission: closing a day the person forgot to close.
--
-- Default false, and deliberately so. Auto punch out writes an out-punch that
-- nobody made, and a day closed by a timer pays differently from a day closed
-- by a person — that is a decision an admin takes per employee, not one this
-- migration takes for every team at once.
-- -----------------------------------------------------------------------------
alter table public.app_management_attendance_permissions
    add column if not exists auto_punch_out boolean not null default false;

-- -----------------------------------------------------------------------------
-- 3. How many times a phone may try before it is locked out.
--
-- Lives on settings rather than per employee because it is a rule about the
-- app, not about a person, and because the screen that sets it sets it once
-- for everyone shown.
-- -----------------------------------------------------------------------------
alter table public.app_management_settings
    add column if not exists mobile_attempt_limit integer not null default 7;

alter table public.app_management_settings
    drop constraint if exists app_management_settings_attempt_check;
alter table public.app_management_settings
    add constraint app_management_settings_attempt_check
    check (mobile_attempt_limit between 1 and 10);
