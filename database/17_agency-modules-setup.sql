-- AKAAL GROUP CRM: shared Activity & Alert log for ALL staff + new event columns.
-- Run once in Supabase -> SQL Editor. Safe to run again.
-- Needs alerts-setup.sql to have been run before (it creates public.activity_log).

alter table public.activity_log add column if not exists staff_id uuid;      -- staff the event belongs to (actor, or assigned staff for system alerts)
alter table public.activity_log add column if not exists mins integer;       -- response time in minutes (alert resolved)
alter table public.activity_log add column if not exists ukey text;          -- de-duplication key (red/hot alert fires only once)

create unique index if not exists activity_ukey_idx on public.activity_log (ukey);
create index if not exists activity_staff_idx on public.activity_log (staff_id, at desc);

-- every active staff member (not only Admin) can read the log and add their own events
drop policy if exists "log admin read"   on public.activity_log;
drop policy if exists "log staff read"   on public.activity_log;
drop policy if exists "log staff insert" on public.activity_log;
create policy "log staff read"   on public.activity_log for select to authenticated using (public.is_active());
create policy "log staff insert" on public.activity_log for insert to authenticated
  with check (public.is_active() and (user_id is null or user_id = auth.uid()));

grant select, insert on public.activity_log to authenticated;
revoke all on public.activity_log from anon;
