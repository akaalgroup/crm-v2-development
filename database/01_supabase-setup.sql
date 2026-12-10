-- =====================================================================
-- Lead Manager: Supabase setup (run once in Supabase > SQL Editor > New query)
-- Roles: admin (everything) and staff (no delete, no cost/profit access)
-- =====================================================================

-- ---------- 1. profiles (linked to Supabase Auth) ----------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null default '',
  email      text,
  role       text not null default 'staff' check (role in ('admin', 'staff')),
  active     boolean not null default false,   -- new users wait for admin approval
  created_at timestamptz not null default now()
);

-- Create a profile automatically for every new auth user (always staff, inactive).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role, active)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    'staff',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profiles for users that already exist
insert into public.profiles (id, full_name, email)
select id, split_part(email, '@', 1), email from auth.users
on conflict (id) do nothing;

-- ---------- 2. helper functions used by the security rules ----------
create or replace function public.is_active()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin');
$$;

-- ---------- 3. bookings / leads ----------
create table if not exists public.leads (
  id         uuid primary key default gen_random_uuid(),
  data       jsonb not null default '{}'::jsonb,   -- name, phone, PNR, status, payments, etc.
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leads_created_at_idx on public.leads (created_at desc);

-- ---------- 4. notes (one row per note, optional screenshot) ----------
create table if not exists public.lead_notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads(id) on delete cascade,
  text       text not null default '',
  image      text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (length(text) > 0 or image is not null)
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id);

-- ---------- 5. cost / profit (admin only) ----------
create table if not exists public.lead_finance (
  lead_id    uuid primary key references public.leads(id) on delete cascade,
  cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  sell_price numeric(12,2) not null default 0 check (sell_price >= 0),
  profit     numeric(12,2) generated always as (sell_price - cost_price) stored,
  updated_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

-- ---------- 6. tracking: who created / updated (cannot be faked by the browser) ----------
create or replace function public.track_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists leads_track on public.leads;
create trigger leads_track before insert or update on public.leads
  for each row execute function public.track_row();

drop trigger if exists finance_track on public.lead_finance;
create trigger finance_track before insert or update on public.lead_finance
  for each row execute function public.track_row();

create or replace function public.track_note()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists notes_track on public.lead_notes;
create trigger notes_track before insert on public.lead_notes
  for each row execute function public.track_note();

-- ---------- 7. merge function (changes only the fields you send) ----------
create or replace function public.merge_lead(p_id uuid, p_patch jsonb)
returns void
language sql
security invoker
as $$
  update public.leads set data = data || p_patch where id = p_id;
$$;

-- ---------- 8. security rules (Row Level Security) ----------
alter table public.profiles     enable row level security;
alter table public.leads        enable row level security;
alter table public.lead_notes   enable row level security;
alter table public.lead_finance enable row level security;

-- profiles: active users can read names; only admin can change roles / approve
drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles admin update" on public.profiles;
create policy "profiles read" on public.profiles
  for select to authenticated
  using (public.is_active() or id = auth.uid());   -- inactive users can read only their own row
create policy "profiles admin update" on public.profiles
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- leads: staff can view, add and update; ONLY admin can delete
drop policy if exists "leads read"   on public.leads;
drop policy if exists "leads insert" on public.leads;
drop policy if exists "leads update" on public.leads;
drop policy if exists "leads delete" on public.leads;
create policy "leads read"   on public.leads for select to authenticated using (public.is_active());
create policy "leads insert" on public.leads for insert to authenticated with check (public.is_active());
create policy "leads update" on public.leads for update to authenticated
  using (public.is_active()) with check (public.is_active());
create policy "leads delete" on public.leads for delete to authenticated using (public.is_admin());

-- notes: staff can read and add; ONLY admin can delete; nobody edits old notes
drop policy if exists "notes read"   on public.lead_notes;
drop policy if exists "notes insert" on public.lead_notes;
drop policy if exists "notes delete" on public.lead_notes;
create policy "notes read"   on public.lead_notes for select to authenticated using (public.is_active());
create policy "notes insert" on public.lead_notes for insert to authenticated with check (public.is_active());
create policy "notes delete" on public.lead_notes for delete to authenticated using (public.is_admin());

-- cost / profit: admin only (staff cannot read or write a single row)
drop policy if exists "finance admin all" on public.lead_finance;
create policy "finance admin all" on public.lead_finance
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- nobody without login can touch anything
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
grant execute on function public.is_active() to authenticated;
grant execute on function public.is_admin()  to authenticated;
grant execute on function public.merge_lead(uuid, jsonb) to authenticated;

-- ---------- 9. live updates between users ----------
alter publication supabase_realtime add table public.leads;
alter publication supabase_realtime add table public.lead_notes;
alter publication supabase_realtime add table public.lead_finance;
alter publication supabase_realtime add table public.profiles;

-- =====================================================================
-- 10. YOUR FIRST ADMIN (run AFTER you create your user, see README step 3)
-- Replace the email and name, then run just this statement:
--
--   update public.profiles
--      set role = 'admin', active = true, full_name = 'Your Name'
--    where email = 'you@example.com';
-- =====================================================================
