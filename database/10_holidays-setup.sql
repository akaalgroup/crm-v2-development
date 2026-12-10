-- AKAAL GROUP: holidays and leave. Run once in Supabase -> SQL Editor. Safe to re-run.
create table if not exists public.holidays (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles(id) on delete cascade,   -- null = whole office (public holiday)
  day_from   date not null,
  day_to     date not null,
  kind       text not null default 'leave' check (kind in ('holiday','leave','sick')),
  note       text not null default '',
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (day_to >= day_from)
);
alter table public.holidays enable row level security;

drop policy if exists hol_read on public.holidays;
create policy hol_read on public.holidays for select to authenticated using (public.is_active());
drop policy if exists hol_ins on public.holidays;
create policy hol_ins on public.holidays for insert to authenticated
  with check (public.is_active() and (public.is_admin() or (user_id = auth.uid() and kind <> 'holiday')));
drop policy if exists hol_del on public.holidays;
create policy hol_del on public.holidays for delete to authenticated
  using (public.is_admin() or (created_by = auth.uid() and user_id = auth.uid()));

-- permissions (needed on this project)
grant select, insert, delete on public.holidays to authenticated;
