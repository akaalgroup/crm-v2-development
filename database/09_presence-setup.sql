-- AKAAL GROUP: who is online + how long each person worked. Run once in Supabase -> SQL Editor. Safe to re-run.
create table if not exists public.presence (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  last_seen timestamptz not null default now()
);
create table if not exists public.work_time (
  user_id    uuid not null references auth.users(id) on delete cascade,
  day        date not null,
  seconds    int  not null default 0,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.presence  enable row level security;
alter table public.work_time enable row level security;

drop policy if exists presence_read on public.presence;
create policy presence_read on public.presence for select to authenticated using (public.is_active());
drop policy if exists work_read on public.work_time;
create policy work_read on public.work_time for select to authenticated using (public.is_admin() or user_id = auth.uid());
-- nobody writes directly; only the functions below

-- called by the app every minute while the person is really working (tab open + mouse/keyboard used)
create or replace function public.work_ping(p_secs int) returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Rome')::date; s int := least(greatest(coalesce(p_secs,0),0),120);
begin
  if auth.uid() is null or not public.is_active() then return; end if;
  insert into public.presence(user_id,last_seen) values (auth.uid(),now())
    on conflict (user_id) do update set last_seen = now();
  insert into public.work_time(user_id,day,seconds,first_seen,last_seen) values (auth.uid(),d,s,now(),now())
    on conflict (user_id,day) do update set seconds = public.work_time.seconds + s, last_seen = now();
end $$;

-- called on logout so the person shows offline straight away
create or replace function public.work_offline() returns void
language sql security definer set search_path = public as $$
  update public.presence set last_seen = now() - interval '1 hour' where user_id = auth.uid();
$$;

revoke all on function public.work_ping(int), public.work_offline() from public;
grant execute on function public.work_ping(int), public.work_offline() to authenticated;

-- instant "X is online" for everybody (realtime)
do $$ begin
  begin execute 'alter publication supabase_realtime add table public.presence'; exception when duplicate_object then null; end;
end $$;

-- permissions (needed on this project)
grant select on public.presence, public.work_time to authenticated;
