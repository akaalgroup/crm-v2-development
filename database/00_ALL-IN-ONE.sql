-- AKAAL CRM: everything in the right order, for a NEW empty Supabase project. Paste all, Run once.

-- ======================================== 01 supabase-setup.sql ========================================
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

-- ======================================== 02 storage-setup.sql ========================================
-- Private storage for screenshots. Run once in Supabase -> SQL Editor.
insert into storage.buckets (id, name, public) values ('screenshots', 'screenshots', false)
on conflict (id) do nothing;

drop policy if exists "shots read"   on storage.objects;
drop policy if exists "shots insert" on storage.objects;
drop policy if exists "shots delete" on storage.objects;
create policy "shots read"   on storage.objects for select to authenticated
  using (bucket_id = 'screenshots' and public.is_active());
create policy "shots insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'screenshots' and public.is_active());
create policy "shots delete" on storage.objects for delete to authenticated
  using (bucket_id = 'screenshots' and public.is_admin());

-- ======================================== 03 add-users.sql ========================================
-- Lets the ADMIN create staff accounts and reset passwords from inside the CRM (Team page).
-- Run this once in Supabase -> SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.create_staff(p_email text, p_password text, p_name text, p_role text default 'staff')
returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare uid uuid := gen_random_uuid(); em text := lower(trim(p_email));
begin
  if not public.is_admin() then raise exception 'Only an admin can create users'; end if;
  if em is null or em = '' or length(coalesce(p_password,'')) < 8 then raise exception 'Email and a password of at least 8 characters are required'; end if;
  if p_role not in ('admin','staff') then raise exception 'Bad role'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'This email already exists'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
    crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(),
    '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true),
    'email', now(), now(), now());

  insert into public.profiles (id, full_name, email, role, active) values (uid, p_name, em, p_role, true)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, active = true, email = excluded.email;
  return uid;
end $$;

create or replace function public.set_staff_password(p_id uuid, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change passwords'; end if;
  if length(coalesce(p_password,'')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_id;
end $$;

revoke all on function public.create_staff(text,text,text,text) from public, anon;
revoke all on function public.set_staff_password(uuid,text) from public, anon;
grant execute on function public.create_staff(text,text,text,text) to authenticated;
grant execute on function public.set_staff_password(uuid,text) to authenticated;

-- ======================================== 04 alerts-setup.sql ========================================
-- Notifications (on assign), admin-only Activity log, admin-only Recycle bin.
-- Run once in Supabase -> SQL Editor. Safe to run again.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  lead_id uuid,
  message text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  is_read boolean not null default false
);
create index if not exists notif_user_idx on public.notifications (user_id, created_at desc);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_id uuid,
  action text not null,
  lead_id uuid,
  lead_name text,
  detail text
);
create index if not exists activity_at_idx on public.activity_log (at desc);

create table if not exists public.recycle_bin (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lead','note')),
  lead_id uuid,
  title text,
  payload jsonb not null,
  deleted_by uuid,
  deleted_at timestamptz not null default now()
);

alter table public.notifications enable row level security;
alter table public.activity_log  enable row level security;
alter table public.recycle_bin   enable row level security;

drop policy if exists "notif read own"   on public.notifications;
drop policy if exists "notif update own" on public.notifications;
create policy "notif read own"   on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notif update own" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "log admin read" on public.activity_log;
create policy "log admin read" on public.activity_log for select to authenticated using (public.is_admin());

drop policy if exists "bin admin read"   on public.recycle_bin;
drop policy if exists "bin admin delete" on public.recycle_bin;
create policy "bin admin read"   on public.recycle_bin for select to authenticated using (public.is_admin());
create policy "bin admin delete" on public.recycle_bin for delete to authenticated using (public.is_admin());

grant select, update on public.notifications to authenticated;
grant select on public.activity_log to authenticated;
grant select, delete on public.recycle_bin to authenticated;
revoke all on public.notifications, public.activity_log, public.recycle_bin from anon;

-- keep original created_by / created_at when an admin restores something
create or replace function public.track_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;

create or replace function public.track_note() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  new.created_by := auth.uid(); new.created_at := now();
  return new;
end $$;

-- ---------- lead changes -> activity log + notification ----------
create or replace function public.lead_after_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor text; nm text; na text; oa text; det text; changed boolean := false;
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  select coalesce(nullif(full_name,''), email) into actor from public.profiles where id = auth.uid();
  nm := coalesce(new.data->>'name', '(no name)');
  na := coalesce(new.data->>'assigneeId', '');
  oa := case when tg_op = 'UPDATE' then coalesce(old.data->>'assigneeId', '') else '' end;

  if tg_op = 'INSERT' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (auth.uid(), 'created', new.id, nm, coalesce(new.data->>'status',''));
  else
    if coalesce(old.data->>'status','') <> coalesce(new.data->>'status','') then
      changed := true;
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (auth.uid(), 'status', new.id, nm, coalesce(old.data->>'status','') || ' -> ' || coalesce(new.data->>'status',''));
    end if;
    if na <> oa or coalesce(old.data->>'assignee','') <> coalesce(new.data->>'assignee','') then
      changed := true;
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (auth.uid(), 'assigned', new.id, nm, coalesce(nullif(new.data->>'assignee',''), 'nobody'));
    end if;
    if coalesce(old.data->>'closed','false') <> coalesce(new.data->>'closed','false') then
      changed := true;
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (auth.uid(), case when new.data->>'closed' = 'true' then 'closed' else 'reopened' end, new.id, nm, '');
    end if;
    if not changed and (old.data - 'upd' - 'by') <> (new.data - 'upd' - 'by') then
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (auth.uid(), 'edited', new.id, nm, '');
    end if;
  end if;

  if na ~ '^[0-9a-fA-F-]{36}$' and na <> oa and na::uuid is distinct from auth.uid() then
    det := coalesce(actor, 'Someone') || ' assigned you: ' || nm
           || coalesce(' (PNR ' || nullif(new.data->>'pnr','') || ')', '');
    insert into public.notifications(user_id, lead_id, message, created_by)
    select p.id, new.id, det, auth.uid() from public.profiles p where p.id = na::uuid and p.active;
  end if;
  return new;
end $$;

drop trigger if exists leads_audit on public.leads;
create trigger leads_audit after insert or update on public.leads
  for each row execute function public.lead_after_change();

-- ---------- delete -> recycle bin + log ----------
create or replace function public.lead_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.recycle_bin(kind, lead_id, title, payload, deleted_by)
  values ('lead', old.id,
    coalesce(old.data->>'name','') || coalesce(' (PNR ' || nullif(old.data->>'pnr','') || ')', ''),
    jsonb_build_object(
      'lead', to_jsonb(old),
      'notes', coalesce((select jsonb_agg(to_jsonb(n)) from public.lead_notes n where n.lead_id = old.id), '[]'::jsonb),
      'finance', (select to_jsonb(f) from public.lead_finance f where f.lead_id = old.id)),
    auth.uid());
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
  values (auth.uid(), 'deleted', old.id, old.data->>'name', 'moved to Recycle bin');
  return old;
end $$;

drop trigger if exists leads_bin on public.leads;
create trigger leads_bin before delete on public.leads
  for each row execute function public.lead_before_delete();

-- ---------- notes: log add, bin on delete ----------
create or replace function public.note_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.restoring', true), '') = '1' then return new; end if;
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
  select auth.uid(), 'note', new.lead_id, l.data->>'name',
         case when new.text <> '' then left(new.text, 120) else '[screenshot]' end
  from public.leads l where l.id = new.lead_id;
  return new;
end $$;
drop trigger if exists notes_audit on public.lead_notes;
create trigger notes_audit after insert on public.lead_notes
  for each row execute function public.note_after_insert();

create or replace function public.note_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare ln text;
begin
  select l.data->>'name' into ln from public.leads l where l.id = old.lead_id;
  if ln is null and not exists (select 1 from public.leads where id = old.lead_id) then return old; end if; -- lead itself is being deleted
  insert into public.recycle_bin(kind, lead_id, title, payload, deleted_by)
  values ('note', old.lead_id,
    coalesce(ln,'') || ': ' || case when old.text <> '' then left(old.text, 80) else '[screenshot]' end,
    to_jsonb(old), auth.uid());
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
  values (auth.uid(), 'note_deleted', old.lead_id, ln, case when old.text <> '' then left(old.text,120) else '[screenshot]' end);
  return old;
end $$;
drop trigger if exists notes_bin on public.lead_notes;
create trigger notes_bin before delete on public.lead_notes
  for each row execute function public.note_before_delete();

-- ---------- restore (admin only) ----------
create or replace function public.restore_item(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.recycle_bin; f jsonb;
begin
  if not public.is_admin() then raise exception 'Only an admin can restore'; end if;
  select * into r from public.recycle_bin where id = p_id;
  if not found then raise exception 'Item not found'; end if;
  perform set_config('app.restoring', '1', true);
  if r.kind = 'lead' then
    insert into public.leads select * from jsonb_populate_record(null::public.leads, r.payload->'lead');
    insert into public.lead_notes select * from jsonb_populate_recordset(null::public.lead_notes, coalesce(r.payload->'notes','[]'::jsonb));
    f := r.payload->'finance';
    if f is not null and f <> 'null'::jsonb then
      insert into public.lead_finance(lead_id, cost_price, sell_price, updated_by, updated_at)
      select (f->>'lead_id')::uuid, coalesce((f->>'cost_price')::numeric,0), coalesce((f->>'sell_price')::numeric,0), auth.uid(), now();
    end if;
  else
    if not exists (select 1 from public.leads where id = r.lead_id) then raise exception 'Restore the lead first'; end if;
    insert into public.lead_notes select * from jsonb_populate_record(null::public.lead_notes, r.payload);
  end if;
  perform set_config('app.restoring', '', true);
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
  values (auth.uid(), 'restored', r.lead_id, r.title, r.kind);
  delete from public.recycle_bin where id = p_id;
end $$;
revoke all on function public.restore_item(uuid) from public, anon;
grant execute on function public.restore_item(uuid) to authenticated;

-- live updates
do $$ begin
  begin alter publication supabase_realtime add table public.notifications; exception when others then null; end;
end $$;

-- ======================================== 05 code-setup.sql ========================================
-- Gives every user a short unique code (U01, U02 ...). Admin can change it in the Team page.
alter table public.profiles add column if not exists code text;
create unique index if not exists profiles_code_uq on public.profiles (upper(code)) where code is not null and code <> '';

create or replace function public.profiles_set_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.code is null or new.code = '' then
    select coalesce(max(substr(code, 2)::int), 0) + 1 into n from public.profiles where code ~ '^U[0-9]+$';
    new.code := 'U' || lpad(n::text, 2, '0');
  end if;
  new.code := upper(new.code);
  return new;
end $$;
drop trigger if exists profiles_code on public.profiles;
create trigger profiles_code before insert on public.profiles for each row execute function public.profiles_set_code();

-- give a code to everyone who has none yet
do $$ declare r record; n int; begin
  for r in select id from public.profiles where code is null or code = '' order by full_name, email loop
    select coalesce(max(substr(code, 2)::int), 0) + 1 into n from public.profiles where code ~ '^U[0-9]+$';
    update public.profiles set code = 'U' || lpad(n::text, 2, '0') where id = r.id;
  end loop;
end $$;

-- how to check that assigning works (run these two if a user gets no notification):
--   select data->>'name', data->>'assignee', data->>'assigneeId' from public.leads order by updated_at desc limit 5;
--   select user_id, message, is_read, created_at from public.notifications order by created_at desc limit 5;

-- ======================================== 06 whatsapp-setup.sql ========================================
-- WhatsApp -> CRM. Run once in Supabase -> SQL Editor. Safe to run again.
-- NOTE: after this, also run autostage-setup.sql (automatic stage sorting). It replaces wa_ingest with a newer version.
create table if not exists public.wa_inbox (
  wa_id text primary key,            -- WhatsApp message id (stops duplicates)
  phone text,                        -- client's WhatsApp number (digits, with country code)
  lead_id uuid,
  direction text not null check (direction in ('in','out')),
  body text,
  at timestamptz not null default now()
);
alter table public.wa_inbox add column if not exists phone text;
create index if not exists wa_inbox_phone_idx on public.wa_inbox (phone, direction, at desc);
alter table public.wa_inbox enable row level security;   -- no policy: only the server can touch it
revoke all on public.wa_inbox from anon, authenticated;

drop function if exists public.wa_ingest(text,text,text,text,text);
create or replace function public.wa_ingest(p_wa_id text, p_phone text, p_name text, p_text text, p_dir text, p_by uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10);
  lid uuid; ldata jsonb; nm text; asg text; msg text;
begin
  if k = '' or length(k) < 6 then return null; end if;
  if exists (select 1 from public.wa_inbox where wa_id = p_wa_id) then return null; end if;

  -- attach to the client's newest OPEN lead (not closed / info / cancelled)
  select id, data into lid, ldata from public.leads
   where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     and coalesce(data->>'closed','false') <> 'true'
     and coalesce(data->>'status','') not in ('Info','Cancelled')
   order by created_at desc limit 1;

  -- a message we sent from the phone, with no open lead: keep it on the newest lead of any kind
  if lid is null and p_dir <> 'in' then
    select id, data into lid, ldata from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
  end if;

  if lid is null then
    if p_dir <> 'in' then return null; end if;           -- do not create a lead from a message we sent
    lid := gen_random_uuid();
    -- reuse the client's name from an earlier call if we have one
    select data->>'name' into nm from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
    insert into public.leads(id, data) values (lid, jsonb_build_object(
      'name', coalesce(nullif(nm,''), nullif(p_name,''), '+' || regexp_replace(p_phone, '\D', '', 'g')),
      'phone', '+' || regexp_replace(p_phone, '\D', '', 'g'),
      'status', 'New query', 'takenBy', 'WhatsApp',
      'created', (extract(epoch from now()) * 1000)::bigint));
    ldata := (select data from public.leads where id = lid);
  end if;

  -- save the client's WhatsApp profile name on every lead of this number that is still named by its number
  if p_dir = 'in' and nullif(trim(coalesce(p_name,'')),'') is not null then
    update public.leads
       set data = jsonb_set(data, '{name}', to_jsonb(trim(p_name)))
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
       and (coalesce(trim(data->>'name'),'') = '' or coalesce(data->>'name','') ~ '^[+0-9 ()-]+$');
    ldata := (select data from public.leads where id = lid);
  end if;

  -- save the client's WhatsApp profile name when the lead only has a number (a name typed by staff is never overwritten)
  if p_dir = 'in' and coalesce(trim(p_name),'') <> '' and coalesce(ldata->>'name','') ~ '^[+0-9 ()./-]*$' then
    perform set_config('app.restoring', '1', true);
    update public.leads set data = jsonb_set(data, '{name}', to_jsonb(trim(p_name))) where id = lid;
    perform set_config('app.restoring', '', true);
    ldata := jsonb_set(ldata, '{name}', to_jsonb(trim(p_name)));
  end if;

  -- save the client's WhatsApp profile name if the lead only has a phone number as its name
  if p_dir = 'in' and coalesce(trim(p_name),'') <> '' and coalesce(ldata->>'name','') ~ '^[+0-9 ()-]*$' then
    perform set_config('app.restoring', '1', true);
    update public.leads set data = jsonb_set(data, '{name}', to_jsonb(trim(p_name))) where id = lid;
    perform set_config('app.restoring', '', true);
    ldata := jsonb_set(ldata, '{name}', to_jsonb(trim(p_name)));
  end if;

  if p_by is not null then perform set_config('app.restoring', '1', true); end if;   -- keep the sender as note author
  insert into public.lead_notes(lead_id, text, created_by)
  values (lid, case when p_dir = 'in' then 'WhatsApp ' || chr(8601) || ' ' else 'WhatsApp ' || chr(8599) || ' ' end || coalesce(nullif(p_text,''), '[message]'), p_by);
  perform set_config('app.restoring', '', true);
  if p_by is not null and p_dir = 'out' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (p_by, 'wa_reply', lid, coalesce(ldata->>'name',''), left(coalesce(p_text,''), 200));
  end if;
  insert into public.wa_inbox(wa_id, phone, lead_id, direction, body)
  values (p_wa_id, regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), lid, p_dir, left(p_text, 2000));

  asg := coalesce(ldata->>'assigneeId', '');
  nm := coalesce(ldata->>'name', 'client');
  if p_dir = 'in' and asg ~ '^[0-9a-fA-F-]{36}$' then
    msg := 'New WhatsApp from ' || nm || ': ' || left(coalesce(p_text,''), 60);
    insert into public.notifications(user_id, lead_id, message)
    select p.id, lid, msg from public.profiles p where p.id = asg::uuid and p.active;
  end if;
  return lid;
end $$;

revoke all on function public.wa_ingest(text,text,text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.wa_ingest(text,text,text,text,text,uuid) to service_role;

-- ======================================== 07 chat-setup.sql ========================================
-- AKAAL GROUP: staff chat (group + personal), notifications, admin log, quick replies. Run once in Supabase -> SQL Editor. Safe to re-run.
create table if not exists public.team_messages (
  id         uuid primary key default gen_random_uuid(),
  sender     uuid not null default auth.uid(),
  to_user    uuid references public.profiles(id) on delete cascade,   -- null = whole team group
  text       text not null check (length(text) between 1 and 4000),
  created_at timestamptz not null default now()
);
alter table public.team_messages add column if not exists to_user uuid references public.profiles(id) on delete cascade;
create index if not exists team_messages_at_idx on public.team_messages (created_at desc);
alter table public.team_messages enable row level security;
drop policy if exists "chat read"   on public.team_messages;
drop policy if exists "chat insert" on public.team_messages;
drop policy if exists "chat delete" on public.team_messages;
create policy "chat read"   on public.team_messages for select to authenticated
  using (public.is_active() and (to_user is null or to_user = auth.uid() or sender = auth.uid()));
create policy "chat insert" on public.team_messages for insert to authenticated
  with check (public.is_active() and sender = auth.uid());
create policy "chat delete" on public.team_messages for delete to authenticated using (public.is_admin());
grant select, insert, delete on public.team_messages to authenticated;
grant all on public.team_messages to service_role;
do $$ begin alter publication supabase_realtime add table public.team_messages; exception when others then null; end $$;

-- every chat message goes into the admin activity log; a personal message also notifies the receiver
create or replace function public.chat_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare sn text; rn text;
begin
  select coalesce(nullif(full_name,''), email, 'a team member') into sn from public.profiles where id = new.sender;
  if new.to_user is null then
    insert into public.activity_log(user_id, action, detail) values (new.sender, 'chat', 'Team group: ' || left(new.text, 200));
  else
    select coalesce(nullif(full_name,''), email, 'a team member') into rn from public.profiles where id = new.to_user;
    insert into public.activity_log(user_id, action, detail) values (new.sender, 'chat', 'To ' || coalesce(rn,'?') || ': ' || left(new.text, 200));
    insert into public.notifications(user_id, message, created_by) values (new.to_user, 'Chat from ' || coalesce(sn,'?') || ': ' || left(new.text, 60), new.sender);
  end if;
  return new;
end $$;
drop trigger if exists chat_notify on public.team_messages;
create trigger chat_notify after insert on public.team_messages for each row execute function public.chat_after_insert();

-- quick replies for WhatsApp (admin edits, everyone uses)
create table if not exists public.quick_replies (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.quick_replies enable row level security;
drop policy if exists "qr read"  on public.quick_replies;
drop policy if exists "qr write" on public.quick_replies;
create policy "qr read"  on public.quick_replies for select to authenticated using (public.is_active());
create policy "qr write" on public.quick_replies for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.quick_replies to authenticated;
grant all on public.quick_replies to service_role;
insert into public.quick_replies(title, text)
select * from (values
 ('Greeting', 'Hello {name}, thank you for contacting AKAAL GROUP. How can we help you?'),
 ('Send details', 'Please send your travel dates, route and number of passengers, and we will share the best fare.'),
 ('Passport copy', 'Please send a clear copy of the passport (photo page) for each passenger.'),
 ('PNR created', 'Hello {name}, your booking is held. Please confirm and pay before the time limit to keep the fare.'),
 ('Payment received', 'Thank you {name}, we have received your payment. Your ticket will be issued shortly.'),
 ('Ticket issued', 'Hello {name}, your ticket is issued. Please check the attached ticket and let us know if anything is wrong.')
) v(title, text) where not exists (select 1 from public.quick_replies);


-- System check (admin only): shows if the chat notification trigger and key tables are in place
create or replace function public.crm_health() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select jsonb_build_object(
    'chat_trigger',   exists(select 1 from pg_trigger where tgname='chat_notify' and not tgisinternal),
    'wa_inbox',       to_regclass('public.wa_inbox') is not null,
    'wa_ingest',      exists(select 1 from pg_proc where proname='wa_ingest'),
    'vault_items',    to_regclass('public.vault_items') is not null,
    'quick_replies',  to_regclass('public.quick_replies') is not null,
    'notifications',  to_regclass('public.notifications') is not null,
    'last_incoming',  (select max(created_at) from public.wa_inbox where dir='in'),
    'last_outgoing',  (select max(created_at) from public.wa_inbox where dir='out')
  ) into r;
  return r;
end $$;
revoke all on function public.crm_health() from public;
grant execute on function public.crm_health() to authenticated;

-- ======================================== 08 vault-setup.sql ========================================
-- AKAAL GROUP: Vault (bank details, Amadeus IDs, emails, Authenticator codes). Run once in Supabase -> SQL Editor.
-- Everyone in the team (active users) can see the items. Only an admin can add, edit or delete.
create table if not exists public.vault_items (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('bank','amadeus','email')),
  title      text not null,
  fields     jsonb not null default '{}'::jsonb,   -- label -> value
  totp       text,                                  -- Authenticator secret key (optional)
  shared     boolean not null default false,        -- true = staff can see it
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vault_items enable row level security;
drop policy if exists "vault read"   on public.vault_items;
drop policy if exists "vault insert" on public.vault_items;
drop policy if exists "vault update" on public.vault_items;
drop policy if exists "vault delete" on public.vault_items;
create policy "vault read"   on public.vault_items for select to authenticated using (public.is_active());
create policy "vault insert" on public.vault_items for insert to authenticated with check (public.is_active());
create policy "vault update" on public.vault_items for update to authenticated using (public.is_admin() or created_by = auth.uid()) with check (public.is_admin() or created_by = auth.uid());
create policy "vault delete" on public.vault_items for delete to authenticated using (public.is_admin() or created_by = auth.uid());
grant select, insert, update, delete on public.vault_items to authenticated;
grant all on public.vault_items to service_role;

-- if you ran an older version of this file, this keeps existing items visible to the whole team
update public.vault_items set shared = true;

-- ======================================== 09 presence-setup.sql ========================================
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

-- ======================================== 10 holidays-setup.sql ========================================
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

-- ======================================== 11 board-setup.sql ========================================
-- AKAAL CRM: team-wide board / stage settings (admin edits, everybody sees). Safe to run again.
create table if not exists public.crm_settings (key text primary key, value text not null);
alter table public.crm_settings enable row level security;
revoke all on public.crm_settings from anon, authenticated;

create or replace function public.crm_cfg_get() returns text
language sql security definer set search_path = public as $$
  select value from public.crm_settings where key = 'board_cfg' and auth.uid() is not null
$$;

create or replace function public.crm_cfg_set(p_val text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change the board settings'; end if;
  if p_val is null or length(p_val) > 20000 then raise exception 'Settings too long'; end if;
  perform p_val::jsonb;                                   -- must be valid JSON
  insert into public.crm_settings(key, value) values ('board_cfg', p_val)
  on conflict (key) do update set value = excluded.value;
end $$;

revoke all on function public.crm_cfg_get() from public, anon;
revoke all on function public.crm_cfg_set(text) from public, anon;
grant execute on function public.crm_cfg_get() to authenticated;
grant execute on function public.crm_cfg_set(text) to authenticated;

-- ======================================== 12 voice-setup.sql ========================================
-- AKAAL GROUP CRM: stores the text of client voice notes (written by the voice-transcribe Edge Function).
-- Run once in Supabase -> SQL Editor. Safe to run again.
create table if not exists public.voice_tr (
  note_id uuid primary key,
  lead_id uuid,
  transcript text not null default '',
  gist text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists voice_tr_lead_idx on public.voice_tr (lead_id);
alter table public.voice_tr enable row level security;
drop policy if exists "voice read" on public.voice_tr;
create policy "voice read" on public.voice_tr for select to authenticated using (public.is_active());
grant select on public.voice_tr to authenticated;       -- only the Edge Function (service role) writes
revoke all on public.voice_tr from anon;

-- ======================================== 13 autostage-setup.sql ========================================
-- AKAAL GROUP: automatic stage sorting of WhatsApp chats. Run in Supabase -> SQL Editor AFTER whatsapp-setup.sql. Safe to re-run.
-- Stages used:  Follow-up = "Quote Sent" | Ticket Issue = "Ready to Issue" (staff still has to create the PNR)
--               Payment Receipt = NO stage change, orange tag "Payment Verification Needed" (staff checks the bank, then moves it by hand)
--               Flight Change = "Date Change" | New Inquiry = "New query" (stays) | Needs Review = stage not changed, orange tag

-- ===== Media columns (photos / PDFs): the message record keeps type, storage path, mime type, file name and caption =====
alter table public.wa_inbox   add column if not exists message_type text not null default 'text';
alter table public.wa_inbox   add column if not exists storage_path  text;
alter table public.wa_inbox   add column if not exists mime_type     text;
alter table public.wa_inbox   add column if not exists file_name     text;
alter table public.wa_inbox   add column if not exists caption       text;
alter table public.lead_notes add column if not exists media_type    text;   -- 'image' | 'document'
alter table public.lead_notes add column if not exists mime_type     text;
alter table public.lead_notes add column if not exists file_name     text;
alter table public.lead_notes add column if not exists wa_id         text;
alter table public.lead_notes add column if not exists recv_at       timestamptz;   -- when the webhook received the message (speed measuring)
alter table public.lead_notes add column if not exists prov_at       timestamptz;   -- the time WhatsApp says the message was sent

create or replace function public.wa_rank(p_stage text) returns int
language sql immutable as $$
  select case coalesce(p_stage,'')
    when 'New query' then 0 when 'Missed Call' then 0
    when 'Quote Sent' then 1 when 'Follow-up' then 1 when 'Waiting client' then 1 when 'Date Change' then 1
    when 'Ready to Issue' then 2 when 'Document Received' then 2
    when 'PNR created' then 3 when 'PNR Hold' then 3 when 'VOID / issue' then 3 when 'Payment to confirm' then 3
    when 'Issued' then 4 when 'Ticket Issued' then 4
    when 'Payment received' then 5
    else 9 end $$;

-- ===== 0) Who gets a NEW lead? =====
-- 'first_quote' (default): the lead stays unassigned until a staff member sends the first quote from the CRM; that person keeps it.
-- 'round_robin': a brand-new lead is given at once to the next staff member (online people first, then who got a lead longest ago).
-- Switch any time with:  update public.crm_settings set value='round_robin' where key='new_lead_assign';
create table if not exists public.crm_settings (key text primary key, value text not null);
alter table public.crm_settings enable row level security;
revoke all on public.crm_settings from anon, authenticated;
insert into public.crm_settings(key,value) values ('new_lead_assign','first_quote') on conflict (key) do nothing;

create or replace function public.wa_pick_staff() returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid; q text;
begin
  q := 'select p.id from public.profiles p where p.active and coalesce(p.role,''staff'') <> ''admin'' order by ' ||
       case when to_regclass('public.presence') is not null
            then '(case when exists(select 1 from public.presence x where x.user_id = p.id and x.last_seen > now() - interval ''150 seconds'') then 0 else 1 end), ' else '' end ||
       '(select max(l.created_at) from public.leads l where l.data->>''assigneeId'' = p.id::text) asc nulls first limit 1';
  execute q into r;
  if r is null then select p.id into r from public.profiles p where p.active order by random() limit 1; end if;
  return r;
end $$;
revoke all on function public.wa_pick_staff() from public, anon, authenticated;
grant execute on function public.wa_pick_staff() to service_role;

-- ===== 0b) What kind of file is it? (file name / caption markers, so a ticket PDF is NOT taken for a quote) =====
create or replace function public.wa_docmark(p_name text, p_mime text, p_text text) returns text
language sql immutable as $$
  select case when coalesce(p_name,'') ~* '\.pdf$' or coalesce(p_mime,'') ~* 'pdf' then
           ' pdfdoc'
           || case when lower(coalesce(p_name,'') || ' ' || coalesce(p_text,'')) ~ '(ticket|tkt|e-ticket|biglietto|itinerary|pnr|boarding|issued|emess)' or coalesce(p_name,'') || ' ' || coalesce(p_text,'') ~ '(ਟਿਕਟ|टिकट|टिकिट)' then ' ticketdoc' else '' end
           || case when lower(coalesce(p_name,'') || ' ' || coalesce(p_text,'')) ~ '(quot|preventivo|offer|proforma|estimate|fare|price|rate)' then ' quotedoc' else '' end
         else '' end $$;

-- ===== 1) RULES (pure function: text in, category out). Works for English, Hindi and Punjabi (Roman + Devanagari + Gurmukhi) =====
create or replace function public.wa_classify(p_stage text, p_dir text, p_kind text, p_text text)
returns table(cat text, target text, rule text, conf text, reason text)
language plpgsql immutable as $$
declare
  t text := lower(coalesce(p_text,''));
  rk int := public.wa_rank(p_stage);
  hasdoc boolean := coalesce(p_kind,'') in ('image','document','sticker');
  booked boolean := coalesce(p_stage,'') in ('PNR created','PNR Hold','Issued','Ticket Issued','Payment received','Date Change');
  pay_w boolean; pay_d boolean; neg boolean; fc boolean; acc boolean; accneg boolean; ack boolean; price boolean; acc2 boolean; weak boolean;
begin
  if t like '[% received - open whatsapp%' or t like '[photo]%' or t like '[pdf]%' then t := regexp_replace(t, '^\[[^\]]*\]\s*(received - open whatsapp to see it)?', ''); end if;
  t := btrim(t);
  if rk = 9 then return; end if;                       -- Info / Cancelled / unknown stage: never touch
  if coalesce(p_kind,'') = 'reaction' then return; end if;   -- an emoji reaction (thumbs-up, folded hands ...) never moves a stage

  pay_w := t ~ '\y(payment|paymnt|pymt|paid|pay|paise|paisa|pese|bonifico|transfer|transferred|receipt|ricevuta|screenshot|ss|utr|txn|transaction|slip|upi|gpay|paytm|phonepe|neft|imps|rtgs|wire|deposit|deposited)\y' or t ~ 'पेमेंट|भुगतान|पैसे|पैसा|रसीद|ਪੇਮੈਂਟ|ਪੈਸੇ|ਪੈਸਾ|ਰਸੀਦ';
  pay_d := t ~ '\y(done|completed|complete|sent|made|kar diya|kar di|kr diya|kr di|kar ditta|kar ditti|kita|kitta|kitti|kar dita|ho gya|ho gaya|ho gyi|ho gayi|hogya|hogaya|bhej diya|bhej di|bhej ditta|bhej ditti|bheja|fatto|effettuato|inviato|paid|deposited|attached)\y' or t ~ 'कर दिया|कर दी|कर दिए|हो गया|हो गई|भेज दिया|भेज दी|ਕਰ ਦਿੱਤਾ|ਕਰ ਦਿੱਤੀ|ਕਰਤਾ|ਹੋ ਗਿਆ|ਹੋ ਗਈ|ਭੇਜ ਦਿੱਤਾ|ਭੇਜ ਦਿੱਤੀ|ਕੀਤਾ|ਕੀਤੀ';
  neg   := t ~ '\y(not|nahi|nhi|nai|no|kal|later|baad|tomorrow|karunga|karungi|karenge|karna|karni|krna|krni|krunga|karwana|will|wait|when|kab|kida|kive|kaise|kese|how|link|account|iban|details|detail)\y' or t ~ 'नहीं|कल|बाद|करूंगा|करूँगा|करेंगे|कब|कैसे|ਨਹੀਂ|ਕੱਲ|ਬਾਅਦ|ਕਰਾਂਗਾ|ਕਰਾਂਗੇ|ਕਦੋਂ|ਕਿਵੇਂ';
  fc    := t ~ '\y(re-?schedul\w*|postpon\w*|prepon\w*|cancel\w*|refund\w*|name (change|correction|correct|spelling)|(change|changing|modify|correct)\w* (the |my |our |of )?(date|dates|flight|time|name|ticket|journey|travel|booking)|(date|flight|time|name|ticket|booking) (change|changes|badal\w*|tabdeel\w*|correction)|badal\w*|tabdeel\w*|badlo|badlna|rimborso|cambio (data|volo|nome)|cambiare|annull\w*|extend|extension)\y' or t ~ 'बदल|रद्द|कैंसल|रिफंड|रीशेड्यूल|ਬਦਲ|ਰੱਦ|ਕੈਂਸਲ|ਰਿਫੰਡ|ਤਬਦੀਲ';
  acc   := t ~ '\y(confirm\w*|book (it|kar|kr|karo|kro|do|krdo|kardo|now)|book kar\w*|issue (it|the ticket|kar|kr|karo|do)|(ticket|tickets|tkt) (kar|kr|bana|bna|chahida|chahiye|chaida|karo|do|de do|book|issue|karna|karni)|go ahead|proceed|lock (it|kar)|finali[sz]e\w*|ok book|okay book|lets go|let''s go|chalo book|confermo|conferma|procedi|emetti|prenota\w*)\y' or t ~ 'कन्फर्म|बुक कर|टिकट (कर|बना|चाहिए)|फाइनल|ਕਨਫਰਮ|ਬੁੱਕ ਕਰ|ਟਿਕਟ (ਕਰ|ਬਣਾ|ਚਾਹੀਦੀ|ਬੁੱਕ)|ਫਾਈਨਲ';
  accneg:= t ~ '\y(not|nahi|nhi|nai|don''?t|dont|later|baad|think|soch\w*|dekh\w*|puch\w*|pucho|ask|discuss|wait|ruk\w*|if|agar|kya|kal|tomorrow|parso|parsu)\y' or t ~ 'नहीं|सोच|पूछ|रुक|ਨਹੀਂ|ਸੋਚ|ਪੁੱਛ';
  -- Punjabi / Hindi "do it" phrases after a quote: "krva rhea", "karwa do", "kar deo", "eh wali final kar do", "ok kar do"
  acc2  := (t ~ '\y(krva|karva|karwa|kerva|krwa|karwao|karao|krao|karvao|kravo)\y'
            or t ~ '\y(kar|kr|karo|kro|kra) (deo|do|dio|diyo|dyo|dijiye|dijyo|den|dena)\y'
            or t ~ '\y(ok|okay|okk) (kar|kr|karo|kro)\y'
            or t ~ '\y(eh|ehh|ih|ye|yeh|is|iss)\s*(wali|vali|wala|vala)\y.*\y(kar|kr|karo|kro|final)\y'
            or t ~ '\yfinal (kar|kr|karo|kro)\y'
            or t ~ '\y(booking|bookin|bukking|bookng|ticket|tkt) ?(kardo|krdo|kar do|kr do|karo|kro|kar deo|kr deo|kardyo|kardiyo)\y'
            or t ~ '\y(kardo|krdo|kardyo|kardiyo|kardena)\y')
           and not (t ~ '\y(kam|less|discount|sasta|saste|sasti|cheap\w*|reduce|ghat\w*|thoda|thora|price|rate|rates|fare|paise|paisa|pese|rupe\w*|euro|payment|paymnt|bonifico|receipt|account|iban|link|photo|pic|msg|message|call|reply|jawab|date|change|cancel\w*|refund\w*)\y' or t ~ '[0-9]{3,}');
  -- very short "done hai" / "bhej do": only counted while the stage is exactly Quote Sent
  weak  := coalesce(p_stage,'') in ('Quote Sent','Follow-up') and t ~ '^[[:space:].!]*((ok|ji|han|haan|hanji|haanji) )?(done( hai| ji| hai ji)?|bhej (do|deo|dio|dyo)|bhejo)[[:space:].!]*$';
  acc   := acc or acc2 or weak;
  ack   := t ~ '^[[:space:].!]*(ok|okay|okk|k|ok ji|thik hai|theek hai|thik|theek|haan|han|ha|haan ji|han ji|ji|ji ji|accha|achha|hmm|hm|yes|yep|sure|alright|fine|bilkul|sahi|ठीक है|ठीक|हाँ|हां|जी|ਠੀਕ ਹੈ|ਠੀਕ|ਹਾਂ ਜੀ|ਹਾਂਜੀ|ਜੀ)( ji| jee| g| ਜੀ)?[[:space:].!]*$';
  price := t ~ '[0-9]{2,}' and (t ~ '\y(fare|fares|price|prices|rate|rates|total|cost|quote|quotation|offer|only|per person|pp|each|eur|euro|euros|inr|rs|usd|aed|kiraya|kiraaya|tariffa|prezzo|costo|totale)\y' or t ~ '[€₹$£]|किराया|ਕਿਰਾਇਆ|रुपये|ਰੁਪਏ|यूरो|ਯੂਰੋ');

  ---------- outgoing (staff -> client) ----------
  if p_dir = 'out' then
    -- staff sent the booking code: "PNR:- PF5MNE" / "Record Locator: 3M8BTY" or Amadeus itinerary lines like "25DEC MXPHEL HK1 10:55"
    if rk <= 2 and (coalesce(p_text,'') ~ '\y(PNR|pnr|Pnr|RECORD LOCATOR|Record Locator|record locator)\y[^A-Za-z0-9]{0,6}(?=[A-Z]*[0-9])[A-Z0-9]{6}\y'
                    or t ~ '[0-9]{2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) [a-z]{6} (hk|hl|dk|kk|tk|sc|ss)[0-9]'
                    -- Amadeus passenger line "1.JOBANPREET SINGH/MR" (the booking code line may have no "PNR" label)
                    or coalesce(p_text,'') ~ '(^|\n)[ \t]*1\.[ \t]*[A-Za-z][A-Za-z .''-]*/[A-Za-z]') then
      return query select 'pnr_created','PNR created','out_pnr','high','staff sent the PNR / booking code'; return; end if;
    if rk = 0 then
      if price then return query select 'follow_up','Quote Sent','out_price','high','staff sent a fare / price'; return; end if;
      -- a PDF is NOT blindly a quote: a ticket / itinerary PDF (or any PDF that does not say quote / offer / fare) is left alone - the CRM reads the PDF text and decides
      if hasdoc and (t !~ '\ypdfdoc\y' or (t ~ '\yquotedoc\y' and t !~ '\yticketdoc\y')) then return query select 'follow_up','Quote Sent','out_attachment','med','staff sent a file or photo (probably a quote)'; return; end if;
    end if;
    return;
  end if;

  ---------- incoming (client -> staff) ----------
  -- Payment receipt
  -- payment words / receipts move the lead to "Payment to confirm" (NEVER to "Payment received": staff checks the bank first) and also raise the orange tag
  if rk <> 5 then
    if pay_w and pay_d and not neg then
      return query select 'payment_receipt','Payment to confirm','pay_text','med','Payment Verification Needed: client says payment is done'; return; end if;
    if hasdoc and pay_w and not neg then
      return query select 'payment_receipt','Payment to confirm','pay_attach_word','med','Payment Verification Needed: client sent a file/photo with a payment word'; return; end if;
    if hasdoc and t = '' and coalesce(p_stage,'') in ('Ready to Issue','PNR created','PNR Hold','Waiting client','Issued','Ticket Issued') then
      return query select 'needs_review',null::text,'attachment_after_accept','low','File/photo received: payment proof or passport? Please check'; return; end if;
  end if;
  -- a voice note after the quote: nobody can read it automatically, so staff must listen (orange tag, the AI is not asked)
  if coalesce(p_kind,'') = 'audio' and rk between 1 and 3 then
    return query select 'needs_review',null::text,'voice_note','low','Voice message: please listen (accepting, paying or asking?)'; return; end if;
  -- Flight change
  if fc then
    if booked then return query select 'flight_change','Date Change','change_words','high','client asks for change / cancel / refund / correction after booking'; return; end if;
    return query select 'needs_review',null::text,'change_words_prebooking','low','change / cancel words before any booking'; return;
  end if;
  -- Accepts the fare
  if acc then
    if rk = 1 and not accneg then return query select 'ticket_issue','Ready to Issue','accept_words','high','client accepted the fare and asks to book / issue'; return; end if;
    if rk = 1 then return query select 'follow_up','Quote Sent','considering','high','client is thinking / asking about the quote'; return; end if;
    if rk = 0 then return query select 'new_inquiry','New query','inquiry','med','booking words but no quote sent yet'; return; end if;
    return;
  end if;
  -- Attachment with no clear meaning
  if hasdoc and rk = 1 and t = '' then
    return query select 'needs_review',null::text,'attachment_after_quote','low','file/photo after quote: payment, passport or something else?'; return; end if;
  -- Short "ok" after a quote
  if rk = 1 and ack then
    return query select 'needs_review',null::text,'short_ack','low','short reply after quote: accepting or only acknowledging?'; return; end if;
  -- Normal talk
  if rk = 1 then return query select 'follow_up','Quote Sent','after_quote','med','client talking about the quote'; return; end if;
  if rk = 0 then return query select 'new_inquiry','New query','inquiry','med','fresh fare / route question or general chat'; return; end if;
  return;
end $$;

-- ===== 2) APPLY (checks safety rules, writes the audit trail; idempotent per message) =====
create or replace function public.wa_apply_stage(p_lead uuid, p_wa_id text, p_cat text, p_target text, p_rule text, p_conf text, p_reason text, p_src text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  d jsonb; cur text; rk int; nowms bigint := (extract(epoch from now())*1000)::bigint; ok boolean := false; payok boolean := false;
  mark text := ' #msg:' || coalesce(p_wa_id,'') || ':' || coalesce(p_src,'rule') || '#'; nm text;
begin
  select data into d from public.leads where id = p_lead for update;
  if d is null then return 'no lead'; end if;
  if exists (select 1 from public.activity_log where lead_id = p_lead and action like 'auto_stage%' and detail like '%' || mark) then return 'duplicate'; end if;
  cur := coalesce(d->>'status',''); rk := public.wa_rank(cur); nm := coalesce(d->>'name','');
  if rk = 9 or coalesce(d->>'closed','false') = 'true' then return 'skipped'; end if;
  if (d->>'stLock') ~ '^[0-9]+$' and nowms - (d->>'stLock')::bigint < 7200000 then return 'locked'; end if;   -- staff changed the stage by hand in the last 2 hours

  payok := p_cat = 'payment_receipt' and p_target = 'Payment to confirm' and rk <= 3 and cur <> 'Payment to confirm';
  perform set_config('app.restoring','1',true);
  if p_cat = 'needs_review' or (p_cat = 'payment_receipt' and not payok) then
    -- a later unclear message must not replace an open "Payment Verification Needed" flag
    update public.leads set data = data || jsonb_build_object('review', true,
        'reviewWhy', case when coalesce(d->>'review','false') = 'true' and coalesce(d->>'reviewWhy','') like 'Payment Verification Needed%' and p_reason not like 'Payment Verification Needed%' then d->>'reviewWhy' else p_reason end,
        'reviewMsg', p_wa_id, 'reviewAt', nowms) where id = p_lead;
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (null, 'auto_stage', p_lead, nm, 'Needs review: ' || p_reason || ' (rule ' || p_rule || ')' || mark);
    perform set_config('app.restoring','',true); return 'review';
  end if;

  ok := case p_target
    when 'Quote Sent'       then rk = 0
    when 'Ready to Issue'   then rk <= 1
    when 'PNR created'      then rk <= 2
    when 'Payment to confirm' then payok
    when 'Document Received' then rk <= 2 and cur <> 'Document Received'
    when 'Date Change'      then rk in (3,4,5)
    else false end;
  if not ok then
    if coalesce((d->>'review')::boolean,false) and p_src = 'ai' then
      update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object('review', false) where id = p_lead;
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
        values (null, 'auto_stage', p_lead, nm, 'AI checked: stage kept as ' || cur || ' (' || p_cat || '). ' || coalesce(p_reason,'') || mark);
    end if;
    perform set_config('app.restoring','',true); return 'no change';
  end if;

  update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object(
      'status', p_target, 'upd', nowms, 'review', (p_cat = 'payment_receipt'),
      'autoStage', jsonb_build_object('from', cur, 'to', p_target, 'cat', p_cat, 'rule', p_rule, 'why', p_reason, 'src', p_src, 'at', nowms, 'msg', p_wa_id)
    ) || case when p_cat = 'payment_receipt' then jsonb_build_object('reviewWhy', p_reason, 'reviewMsg', p_wa_id, 'reviewAt', nowms) else '{}'::jsonb end where id = p_lead;
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (null, 'auto_stage', p_lead, nm, cur || ' -> ' || p_target || ' | ' || p_reason || ' (rule ' || p_rule || ', ' || p_src || ')' || mark);
  insert into public.lead_notes(lead_id, text, created_by)   -- visible audit line inside the chat
    values (p_lead, 'Auto-sort: ' || cur || ' -> ' || p_target || ' (' || p_reason || ')', null);
  perform set_config('app.restoring','',true);
  return 'moved';
end $$;
revoke all on function public.wa_apply_stage(uuid,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_apply_stage(uuid,text,text,text,text,text,text,text) to service_role;

-- ===== 2b) Repeat client: a client whose ticket is already Issued / Payment received asks for a NEW ticket =====
-- the new request becomes a NEW lead (New query, same staff); the finished lead is left as it is.
create or replace function public.wa_is_new_trip(p_text text, p_dir text default 'in') returns boolean
language plpgsql immutable as $$
declare t text := lower(coalesce(p_text,'')); route boolean; dt boolean;
begin
  if length(t) < 4 then return false; end if;
  route := t ~ '\y[a-z]{3,}\s+(to|se|ton|tak|nu|ko)\s+[a-z]{3,}\y';
  dt := t ~ '\y[0-9]{1,2}\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\y' or t ~ '\y(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+[0-9]{1,2}\y';
  if p_dir = 'out' then
    -- staff sends a fare for a new trip (route or dates in it); payment reminders are not a new trip
    return (route or dt) and not (t ~ '\y(payment|paymnt|pending|paid|receipt|bonifico|iban)\y');
  end if;
  -- after-sale talk (changes, cancel, refund, payment, thanks) is NOT a new ticket
  if t ~ '\y(cancel\w*|refund\w*|reschedul\w*|change|correction|bonifico|payment|paymnt|paid|receipt|thanks|thank|shukriya|dhanwad)\y'
     and t !~ '\y(new|naya|nawa|nawi|nayi|naye|hor|another)\y' then return false; end if;
  if t ~ '\y(new|naya|nawa|nawi|nayi|naye|hor|ik hor|ek aur|another|one more|fer|phir)\s+(ticket|tickets|tkt|booking|flight|fare|rate)\y' then return true; end if;
  if t ~ '(ਨਵੀਂ|ਨਵੀ|ਨਵਾਂ|ਹੋਰ|नई|नया|नयी).{0,8}(ਟਿਕਟ|टिकट)' or (t ~ '(ਟਿਕਟ|टिकट)' and t ~ '(ਚਾਹੀਦ|चाहिए|चाहिये|चाहिए)') then return true; end if;
  if (t ~ '\y(ticket|tickets|tkt|fare|fares|rate|rates|price|flight|flights|booking)\y' or t ~ '(ਟਿਕਟ|ਰੇਟ|ਕਿਰਾਇਆ|टिकट|रेट|किराया)') and (route or dt) then return true; end if;
  if t ~ '\y(i want|want|need|chahida|chahide|chahiye|chaida|chahidi|lena|lene|karni|karwani|krni|buy|purchase)\y'
     and t ~ '\y(ticket|tickets|tkt|flight|booking)\y' then return true; end if;
  return false;
end $$;

-- ===== 3) wa_ingest now classifies every new message (new 7th argument p_kind = text / image / document ...) =====
drop function if exists public.wa_ingest(text,text,text,text,text,uuid);
drop function if exists public.wa_ingest(text,text,text,text,text,uuid,text);
drop function if exists public.wa_ingest(text,text,text,text,text,uuid,text,jsonb);
-- p_media (optional) = {"path":"wa/in/xxx.jpg","type":"image|document","mime":"image/jpeg","name":"file.pdf"}  (file already saved in the private 'screenshots' bucket)
create or replace function public.wa_ingest(p_wa_id text, p_phone text, p_name text, p_text text, p_dir text, p_by uuid default null, p_kind text default 'text', p_media jsonb default null, p_recv timestamptz default null, p_prov timestamptz default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10);
  lid uuid; ldata jsonb; nm text; asg text; msg text; c record; rr uuid; who text; mt text := nullif(p_media->>'type',''); shown text;
  rep boolean := false; oldid uuid; oldd jsonb;
begin
  if k = '' or length(k) < 6 then return null; end if;
  if exists (select 1 from public.wa_inbox where wa_id = p_wa_id) then return null; end if;

  select id, data into lid, ldata from public.leads
   where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     and coalesce(data->>'closed','false') <> 'true'
     and coalesce(data->>'status','') not in ('Info','Cancelled')
   order by created_at desc limit 1;

  if lid is null and p_dir <> 'in' then
    select id, data into lid, ldata from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
  end if;

  -- repeat client: the found lead is already finished (Issued / Payment received / closed) and this message is a NEW trip -> new lead
  if lid is not null and (public.wa_rank(ldata->>'status') in (4,5) or coalesce(ldata->>'closed','false') = 'true')
     and public.wa_is_new_trip(p_text, p_dir)
     and (p_dir = 'in' or exists (select 1 from public.wa_classify('New query', 'out', p_kind, p_text) q where q.rule = 'out_price')) then
    rep := true; oldid := lid; oldd := ldata; lid := null;
  end if;

  if lid is null then
    if p_dir <> 'in' and not rep then return null; end if;
    lid := gen_random_uuid();
    select data->>'name' into nm from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
    if coalesce((select value from public.crm_settings where key='new_lead_assign'),'first_quote') = 'round_robin' then rr := public.wa_pick_staff(); end if;
    if rep and coalesce(oldd->>'assigneeId','') <> '' then rr := null; end if;   -- repeat client keeps the same staff member
    insert into public.leads(id, data) values (lid, jsonb_build_object(
      'name', coalesce(nullif(nm,''), nullif(p_name,''), '+' || regexp_replace(p_phone, '\D', '', 'g')),
      'phone', '+' || regexp_replace(p_phone, '\D', '', 'g'),
      'status', 'New query', 'takenBy', 'WhatsApp',
      'created', (extract(epoch from now()) * 1000)::bigint)
      || case when rr is not null then jsonb_build_object('assigneeId', rr::text, 'assignee', (select coalesce(nullif(full_name,''), email) from public.profiles where id = rr)) else '{}'::jsonb end
      || case when rep then jsonb_build_object('repeat', true, 'prevLead', oldid::text)
              || case when coalesce(oldd->>'assigneeId','') <> '' then jsonb_build_object('assigneeId', oldd->>'assigneeId', 'assignee', oldd->>'assignee') else '{}'::jsonb end
         else '{}'::jsonb end);
    ldata := (select data from public.leads where id = lid);
    if rep then
      insert into public.lead_notes(lead_id, text, created_by) values (lid, 'Repeat client: new ticket request. Previous booking was "' || coalesce(oldd->>'status','') || '" - that lead is left as it was.', null);
      insert into public.lead_notes(lead_id, text, created_by) values (oldid, 'Client asked for a NEW ticket - a new lead was created automatically.', null);
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
        values (null, 'repeat_client', lid, coalesce(ldata->>'name',''), 'New lead for repeat client (previous lead was ' || coalesce(oldd->>'status','') || ')');
    end if;
  end if;

  if p_dir = 'in' and nullif(trim(coalesce(p_name,'')),'') is not null then
    update public.leads
       set data = jsonb_set(data, '{name}', to_jsonb(trim(p_name)))
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
       and (coalesce(trim(data->>'name'),'') = '' or coalesce(data->>'name','') ~ '^[+0-9 ()-]+$');
    ldata := (select data from public.leads where id = lid);
  end if;

  if p_by is not null then perform set_config('app.restoring', '1', true); end if;
  shown := case when mt is not null
                then coalesce(nullif(p_text,''), case mt when 'image' then chr(128247) || ' Photo' when 'audio' then chr(127908) || ' Voice message' else chr(128196) || ' ' || coalesce(nullif(p_media->>'name',''),'Document') end)
                else coalesce(nullif(p_text,''), '[message]') end;
  insert into public.lead_notes(lead_id, text, image, media_type, mime_type, file_name, wa_id, created_by, recv_at, prov_at)
  values (lid, case when p_dir = 'in' then 'WhatsApp ' || chr(8601) || ' ' else 'WhatsApp ' || chr(8599) || ' ' end || shown,
          case when mt is not null and coalesce(p_media->>'path','') <> '' then 'sb:' || (p_media->>'path') else null end,
          case when coalesce(p_media->>'path','') <> '' or coalesce(p_media->>'pending','') = 'true' then mt else null end, nullif(p_media->>'mime',''), nullif(p_media->>'name',''), p_wa_id, p_by, p_recv, p_prov);
  perform set_config('app.restoring', '', true);
  if p_by is not null and p_dir = 'out' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (p_by, 'wa_reply', lid, coalesce(ldata->>'name',''), left(coalesce(p_text,''), 200));
  end if;
  insert into public.wa_inbox(wa_id, phone, lead_id, direction, body, message_type, storage_path, mime_type, file_name, caption)
  values (p_wa_id, regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), lid, p_dir, left(shown, 2000), coalesce(mt, case when p_kind in ('image','document') then p_kind else 'text' end),
          nullif(p_media->>'path',''), nullif(p_media->>'mime',''), nullif(p_media->>'name',''), case when mt is not null then nullif(p_text,'') end);

  -- automatic stage sorting (never breaks message saving)
  begin
    select * into c from public.wa_classify(ldata->>'status', p_dir, p_kind,
      coalesce(p_text,'') || case when mt = 'document' and p_dir = 'out' then public.wa_docmark(p_media->>'name', p_media->>'mime', p_text) else '' end || case when mt is not null and coalesce(p_media->>'name','') ~* '(bonifico|bonifc|payment|pagamento|receipt|ricevuta|transfer|trasferimento|sct|swift|iban|neft|imps|upi|paid)' then ' payment receipt' else '' end);
    if c.cat is not null then
      perform public.wa_apply_stage(lid, p_wa_id, c.cat, c.target, c.rule, c.conf, c.reason, 'rule');
    end if;
    -- first quote sent from the CRM: that staff member keeps this lead (an existing owner is never replaced)
    if p_dir = 'out' and p_by is not null and c.cat = 'follow_up' and c.rule in ('out_price','out_attachment')
       and coalesce(ldata->>'assigneeId','') = '' then
      select coalesce(nullif(full_name,''), email) into who from public.profiles where id = p_by and active;
      if who is not null then
        perform set_config('app.restoring','1',true);
        update public.leads set data = data || jsonb_build_object('assigneeId', p_by::text, 'assignee', who) where id = lid;
        insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
          values (p_by, 'assigned', lid, coalesce(ldata->>'name',''), who || ' (first quote sent)');
        perform set_config('app.restoring','',true);
      end if;
    end if;
  exception when others then raise warning 'auto stage failed: %', sqlerrm;
  end;

  -- FOLLOW-UP TIMER: a client reply while the lead is "Quote Sent" / "Follow-up" restarts the 24-hour clock (after the stage rules above had their chance to move it).
  -- A new quote sent by staff does the same. If the lead was in "Follow-up" and the client answers, it goes back to "Quote Sent".
  begin
    declare cs text; fresh boolean := false;
    begin
      select data->>'status' into cs from public.leads where id = lid;
      if cs in ('Quote Sent','Follow-up') then
        fresh := (p_dir = 'in' and coalesce(p_kind,'') <> 'reaction') or exists (select 1 from public.wa_classify('New query', 'out', p_kind, coalesce(p_text,'') || case when mt = 'document' then public.wa_docmark(p_media->>'name', p_media->>'mime', p_text) else '' end) q where q.rule in ('out_price','out_attachment'));
        if fresh then
          perform set_config('app.restoring','1',true);
          if cs = 'Follow-up' then
            update public.leads set data = (data - 'autoStage') || jsonb_build_object('status','Quote Sent') where id = lid;   -- the database trigger restarts quoted_at
            insert into public.lead_notes(lead_id, text, created_by) values (lid, case when p_dir = 'in' then 'Client replied - back to Quote sent, 24-hour timer restarted' else 'New quote sent - back to Quote sent, 24-hour timer restarted' end, null);
          else
            update public.leads set quoted_at = now(), suggested_followup = null where id = lid;
          end if;
          perform set_config('app.restoring','',true);
        elsif cs = 'Follow-up' and p_dir = 'out' then      -- staff already followed up: the AI draft is no longer needed
          update public.leads set suggested_followup = null where id = lid and suggested_followup is not null;
        end if;
      end if;
    end;
  exception when others then raise warning 'follow-up timer failed: %', sqlerrm;
  end;

  asg := coalesce(ldata->>'assigneeId', '');
  nm := coalesce(ldata->>'name', 'client');
  if p_dir = 'in' and asg ~ '^[0-9a-fA-F-]{36}$' then
    msg := 'New WhatsApp from ' || nm || ': ' || left(coalesce(p_text,''), 60);
    insert into public.notifications(user_id, lead_id, message)
    select p.id, lid, msg from public.profiles p where p.id = asg::uuid and p.active;
  end if;
  return lid;
end $$;
revoke all on function public.wa_ingest(text,text,text,text,text,uuid,text,jsonb,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.wa_ingest(text,text,text,text,text,uuid,text,jsonb,timestamptz,timestamptz) to service_role;

-- ===== 4) AI fallback helpers (used by the whatsapp-webhook function when ANTHROPIC_API_KEY is set) =====
create or replace function public.wa_ai_pending(p_wa_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; d jsonb;
begin
  select lead_id, body, direction into r from public.wa_inbox where wa_id = p_wa_id;
  if r.lead_id is null then return null; end if;
  select data into d from public.leads where id = r.lead_id;
  if coalesce((d->>'review')::boolean,false) is not true or d->>'reviewMsg' is distinct from p_wa_id or coalesce(d->>'reviewWhy','') like 'Payment Verification Needed%' or coalesce(d->>'reviewWhy','') like 'Voice message%' then return null; end if;
  return jsonb_build_object('lead', r.lead_id, 'name', d->>'name', 'stage', d->>'status', 'text', r.body, 'dir', r.direction,
    'history', (select coalesce(jsonb_agg(x.text order by x.at desc), '[]'::jsonb) from (select text, created_at as at from public.lead_notes where lead_id = r.lead_id order by created_at desc limit 8) x));
end $$;
revoke all on function public.wa_ai_pending(text) from public, anon, authenticated;
grant execute on function public.wa_ai_pending(text) to service_role;

create or replace function public.wa_ai_apply(p_wa_id text, p_cat text, p_conf text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare lid uuid; tg text;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id;
  if lid is null then return 'no lead'; end if;
  if p_cat not in ('follow_up','ticket_issue','payment_receipt','flight_change','new_inquiry') or p_conf not in ('high','medium') then return 'left for review'; end if;
  if p_cat = 'payment_receipt' then   -- the AI may move to "Payment to confirm" and raise the tag, never to "Payment received"
    return public.wa_apply_stage(lid, p_wa_id, 'payment_receipt', 'Payment to confirm', 'ai_payment', 'med', 'Payment Verification Needed: ' || left(coalesce(p_reason,''),140), 'ai');
  end if;
  tg := case p_cat when 'follow_up' then 'Quote Sent' when 'ticket_issue' then 'Ready to Issue' when 'flight_change' then 'Date Change' else 'New query' end;
  return public.wa_apply_stage(lid, p_wa_id, p_cat, tg, 'ai_' || p_cat, 'med', left(coalesce(p_reason,'AI decision'),160), 'ai');
end $$;
revoke all on function public.wa_ai_apply(text,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_ai_apply(text,text,text,text) to service_role;

-- ===== 5) Manual override from the CRM screen =====
create or replace function public.lead_undo_stage(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb; a jsonb;
begin
  if not public.is_active() then raise exception 'not allowed'; end if;
  select data into d from public.leads where id = p_lead for update;
  a := d->'autoStage';
  if a is null then return; end if;
  update public.leads set data = (data - 'autoStage' - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object(
    'status', a->>'from', 'review', false, 'stLock', (extract(epoch from now())*1000)::bigint, 'upd', (extract(epoch from now())*1000)::bigint) where id = p_lead;
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (auth.uid(), 'auto_stage_undo', p_lead, d->>'name', (a->>'to') || ' -> ' || (a->>'from') || ' (undo of auto-sort)');
end $$;
revoke all on function public.lead_undo_stage(uuid) from public, anon;
grant execute on function public.lead_undo_stage(uuid) to authenticated;

-- ===== 6) AI log: every message that was sent to the AI, and what the AI answered =====
create table if not exists public.ai_log (
  id bigserial primary key, at timestamptz not null default now(),
  wa_id text, lead_id uuid, lead_name text, stage text, msg text,
  answer_cat text, answer_conf text, answer_reason text, result text, src text not null default 'live');
alter table public.ai_log enable row level security;
revoke all on public.ai_log from anon, authenticated;

create or replace function public.ai_log_add(p_wa_id text, p_lead uuid, p_name text, p_stage text, p_msg text, p_cat text, p_conf text, p_reason text, p_result text, p_src text default 'live') returns void
language sql security definer set search_path = public as $$
  insert into public.ai_log(wa_id, lead_id, lead_name, stage, msg, answer_cat, answer_conf, answer_reason, result, src)
  values (p_wa_id, p_lead, p_name, p_stage, left(p_msg,300), p_cat, p_conf, left(p_reason,200), p_result, p_src);
$$;
revoke all on function public.ai_log_add(text,uuid,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ai_log_add(text,uuid,text,text,text,text,text,text,text,text) to service_role;

create or replace function public.ai_log_list(p_limit int default 40) returns setof public.ai_log
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select * from public.ai_log order by id desc limit least(coalesce(p_limit,40),200);
end $$;
revoke all on function public.ai_log_list(int) from public, anon;
grant execute on function public.ai_log_list(int) to authenticated;

-- ===== 7) Old chats: PREVIEW first, nothing changes until an admin presses Apply =====
create table if not exists public.wa_backfill (
  lead_id uuid primary key, lead_name text, phone text, cur_stage text, new_stage text, cat text, rule text, reason text,
  msg_text text, msg_at timestamptz, wa_id text, src text not null default 'rule', status text not null default 'proposed', made_at timestamptz not null default now());
alter table public.wa_backfill enable row level security;
revoke all on public.wa_backfill from anon, authenticated;

-- replays the last p_days of WhatsApp messages of every open lead through the same rules (forward-only), and only WRITES THE PROPOSAL into wa_backfill
create or replace function public.wa_backfill_preview(p_days int default 30) returns int
language plpgsql security definer set search_path = public as $$
declare l record; m record; c record; cur text; st text; rk int; ok boolean; n int := 0;
  fcat text; frule text; freason text; fwa text; fmsg text; fat timestamptz; revc record; hasrev boolean; moved boolean;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  delete from public.wa_backfill where true;
  for l in select id, data from public.leads where coalesce(data->>'closed','false') <> 'true' and public.wa_rank(data->>'status') <> 9 loop
    cur := coalesce(l.data->>'status',''); st := cur; moved := false; hasrev := false; fwa := null;
    for m in select wa_id, direction, body, coalesce(message_type,'text') as kind, at, file_name, mime_type from public.wa_inbox
              where lead_id = l.id and at > now() - make_interval(days => greatest(1, least(coalesce(p_days,30), 365))) order by at, wa_id loop
      select * into c from public.wa_classify(cur, m.direction, m.kind, coalesce(m.body,'') || case when m.kind = 'document' and m.direction = 'out' then public.wa_docmark(m.file_name, m.mime_type, m.body) else '' end);
      if c.cat is null then continue; end if;
      if c.cat = 'needs_review' then
        hasrev := true; fcat := c.cat; frule := c.rule; freason := c.reason; fwa := m.wa_id; fmsg := m.body; fat := m.at;
      else
        hasrev := false;
        if c.target is not null then
          rk := public.wa_rank(cur);
          ok := case c.target when 'Quote Sent' then rk = 0 when 'Ready to Issue' then rk <= 1 when 'PNR created' then rk <= 2 when 'Payment to confirm' then (rk <= 3 and cur <> 'Payment to confirm') when 'Date Change' then rk in (3,4,5) else false end;
          if ok then cur := c.target; moved := true; fcat := c.cat; frule := c.rule; freason := c.reason; fwa := m.wa_id; fmsg := m.body; fat := m.at; end if;
        end if;
      end if;
    end loop;
    if moved and cur <> st then
      insert into public.wa_backfill(lead_id, lead_name, phone, cur_stage, new_stage, cat, rule, reason, msg_text, msg_at, wa_id)
        values (l.id, l.data->>'name', l.data->>'phone', st, cur, fcat, frule, freason, left(coalesce(fmsg,''),200), fat, fwa);
      n := n + 1;
    elsif hasrev and coalesce(l.data->>'review','false') <> 'true' then
      insert into public.wa_backfill(lead_id, lead_name, phone, cur_stage, new_stage, cat, rule, reason, msg_text, msg_at, wa_id)
        values (l.id, l.data->>'name', l.data->>'phone', st, null, 'needs_review', frule, freason, left(coalesce(fmsg,''),200), fat, fwa);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.wa_backfill_preview(int) from public, anon;
grant execute on function public.wa_backfill_preview(int) to authenticated;

create or replace function public.wa_backfill_list() returns setof public.wa_backfill
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select * from public.wa_backfill where status in ('proposed','applied','moved','review','locked','no change','duplicate','skipped') order by (new_stage is null), msg_at desc;
end $$;
revoke all on function public.wa_backfill_list() from public, anon;
grant execute on function public.wa_backfill_list() to authenticated;

-- applies ONLY the leads the admin ticked, through the normal safe path (2h lock, forward-only, audit log + Undo all still work)
create or replace function public.wa_backfill_apply(p_leads uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; res text; mv int := 0; rv int := 0; sk int := 0;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  for r in select * from public.wa_backfill where lead_id = any(p_leads) and status = 'proposed' loop
    res := public.wa_apply_stage(r.lead_id, r.wa_id, r.cat, r.new_stage, coalesce(r.rule,'backfill'), 'med', coalesce(r.reason,'old chat'), 'backfill');
    update public.wa_backfill set status = res where lead_id = r.lead_id;
    if res = 'moved' then mv := mv + 1; elsif res = 'review' then rv := rv + 1; else sk := sk + 1; end if;
  end loop;
  return jsonb_build_object('moved', mv, 'review_tags', rv, 'skipped', sk);
end $$;
revoke all on function public.wa_backfill_apply(uuid[]) from public, anon;
grant execute on function public.wa_backfill_apply(uuid[]) to authenticated;

-- the AI pass over unclear preview rows (called by the crm-ai Edge Function only)
create or replace function public.wa_backfill_ai_set(p_lead uuid, p_cat text, p_conf text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare r record; tg text; rk int; ok boolean;
begin
  select * into r from public.wa_backfill where lead_id = p_lead;
  if r.lead_id is null then return 'none'; end if;
  if p_conf not in ('high','medium') or p_cat not in ('follow_up','ticket_issue','payment_receipt','flight_change','new_inquiry') then
    update public.wa_backfill set src = 'ai', reason = 'AI also unsure: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'unsure'; end if;
  if p_cat = 'payment_receipt' then
    if public.wa_rank(r.cur_stage) <= 3 and r.cur_stage <> 'Payment to confirm' then
      update public.wa_backfill set src = 'ai', cat = 'payment_receipt', new_stage = 'Payment to confirm', rule = 'ai_payment', reason = 'Payment Verification Needed: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'payment_move'; end if;
    update public.wa_backfill set src = 'ai', rule = 'ai_payment', reason = 'Payment Verification Needed: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'payment'; end if;
  tg := case p_cat when 'follow_up' then 'Quote Sent' when 'ticket_issue' then 'Ready to Issue' when 'flight_change' then 'Date Change' else 'New query' end;
  rk := public.wa_rank(r.cur_stage);
  ok := case tg when 'Quote Sent' then rk = 0 when 'Ready to Issue' then rk <= 1 when 'Date Change' then rk in (3,4,5) else false end;
  if ok then
    update public.wa_backfill set src = 'ai', cat = p_cat, new_stage = tg, rule = 'ai_' || p_cat, reason = left(coalesce(p_reason,'AI decision'),160) where lead_id = p_lead; return 'move';
  end if;
  update public.wa_backfill set src = 'ai', status = 'skipped', reason = 'AI: stage stays ' || r.cur_stage || '. ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'keep';
end $$;
revoke all on function public.wa_backfill_ai_set(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_backfill_ai_set(uuid,text,text,text) to service_role;

-- ===== 8) SPEED: the message is saved first, the photo / voice note / PDF is attached a moment later =====
-- webhook calls wa_ingest with p_media = {"type":"image","pending":true,"name":"..."}  (the chat shows "Loading..."), then wa_attach_media when the file is saved
create or replace function public.wa_attach_media(p_wa_id text, p_media jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare ty text := coalesce(p_media->>'type',''); ph text := chr(128247) || ' Photo'; vo text := chr(127908) || ' Voice message';
begin
  if coalesce(p_media->>'path','') <> '' then
    update public.lead_notes set image = 'sb:' || (p_media->>'path'), media_type = ty, mime_type = nullif(p_media->>'mime',''), file_name = nullif(p_media->>'name','') where wa_id = p_wa_id;
    update public.wa_inbox set storage_path = p_media->>'path', mime_type = nullif(p_media->>'mime',''), file_name = nullif(p_media->>'name','') where wa_id = p_wa_id;
    return 'attached';
  end if;
  -- the file could not be saved: show the old fallback line (a caption, if there was one, stays)
  update public.lead_notes set media_type = null,
         text = case when text ~ ('^WhatsApp . (' || ph || '|' || vo || '|' || chr(128196) || ' .*)$')
                     then substr(text, 1, 11) || '[' || coalesce(nullif(ty,''), 'file') || ' received - open WhatsApp to see it]' else text end
   where wa_id = p_wa_id and image is null;
  return 'failed';
end $$;
revoke all on function public.wa_attach_media(text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_attach_media(text,jsonb) to service_role;

-- indexes so the lookups behind every message stay fast as the data grows
create index if not exists leads_phone10_idx      on public.leads ((right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10)));
create index if not exists leads_created_idx      on public.leads (created_at desc);
create index if not exists lead_notes_lead_idx    on public.lead_notes (lead_id, created_at desc);
create index if not exists lead_notes_created_idx on public.lead_notes (created_at desc);
create index if not exists lead_notes_waid_idx    on public.lead_notes (wa_id) where wa_id is not null;
create index if not exists wa_inbox_waid_idx      on public.wa_inbox (wa_id);
create index if not exists wa_inbox_lead_idx      on public.wa_inbox (lead_id, direction, at desc);
create index if not exists activity_lead_idx      on public.activity_log (lead_id, action);

-- ===== 9) TICKS: sent / delivered / read (blue) for messages sent from the CRM or the phone =====
alter table public.lead_notes add column if not exists wa_status text;
create or replace function public.wa_set_status(p_wa_id text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare nr int := case lower(coalesce(p_status,'')) when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end;
begin
  if nr = 0 then return; end if;
  -- only forward (sent -> delivered -> read); "failed" always wins
  update public.lead_notes set wa_status = lower(p_status)
   where wa_id = p_wa_id
     and (nr = 9 or coalesce(case wa_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end, 0) < nr)
     and coalesce(wa_status,'') <> 'failed';
end $$;
revoke all on function public.wa_set_status(text,text) from public, anon, authenticated;
grant execute on function public.wa_set_status(text,text) to service_role;

-- ===== 10) EDITED / DELETED messages: the original chat line is updated instead of a "[edit received]" line =====
create or replace function public.wa_edit_message(p_orig text, p_text text, p_deleted boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare pre text; r record; nt text;
begin
  select id, text into r from public.lead_notes where wa_id = p_orig limit 1;
  if not found then return 'missing'; end if;
  pre := case when r.text like 'WhatsApp ' || chr(8601) || '%' then 'WhatsApp ' || chr(8601) || ' '
              when r.text like 'WhatsApp ' || chr(8599) || '%' then 'WhatsApp ' || chr(8599) || ' ' else '' end;
  nt := case when p_deleted then chr(128683) || ' This message was deleted' else coalesce(p_text,'') || ' (edited)' end;
  update public.lead_notes set text = pre || nt where id = r.id;
  update public.wa_inbox set body = case when p_deleted then '' else coalesce(p_text,'') end where wa_id = p_orig;
  return 'edited';
end $$;
revoke all on function public.wa_edit_message(text,text,boolean) from public, anon, authenticated;
grant execute on function public.wa_edit_message(text,text,boolean) to service_role;

-- ===== 11) AI looks INSIDE photos / PDFs the client sends (done by the whatsapp-webhook function) =====
-- payment proof  -> note with amount / currency / reference + stage "Payment to confirm" (never "Payment received")
-- passport / ID / permesso / visa -> note with the name(s) + document type + stage "Document Received" (no document numbers are stored)
create or replace function public.wa_media_result(p_wa_id text, p_res jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  lid uuid; ldata jsonb; nm text; kind text := lower(coalesce(p_res->>'kind','')); conf text := lower(coalesce(p_res->>'confidence','low'));
  mark text := ' #msg:' || coalesce(p_wa_id,'') || ':vision#'; line text; names text; dt text; amt text; cur text; refn text; dte text; r text; payline text; sp text; el jsonb; expd text; warn boolean := false;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id and direction = 'in';
  if lid is null then return 'no lead'; end if;
  select data into ldata from public.leads where id = lid;
  if ldata is null then return 'no lead'; end if;
  if exists (select 1 from public.activity_log where lead_id = lid and action = 'media_ai' and detail like '%' || mark) then return 'duplicate'; end if;
  nm := coalesce(ldata->>'name','');
  if kind not in ('payment','identity') or conf = 'low' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'AI looked at the file: ' || coalesce(nullif(kind,''),'unclear') || ' (' || conf || ')' || mark);
    return 'unclear';
  end if;

  if kind = 'payment' then
    amt := nullif(left(trim(coalesce(p_res->>'amount','')), 30), ''); cur := nullif(upper(left(trim(coalesce(p_res->>'currency','')), 5)), '');
    refn := nullif(left(trim(coalesce(p_res->>'reference','')), 60), ''); dte := nullif(left(trim(coalesce(p_res->>'date','')), 30), '');
    payline := trim(both ' ' from coalesce(amt || ' ', '') || coalesce(cur, ''));
    line := 'Payment proof (AI read): amount ' || coalesce(nullif(payline,''), 'not readable') || ' | reference ' || coalesce(refn, 'not found') || coalesce(' | date ' || dte, '')
            || '. Check the bank account, then mark Payment received.';
    insert into public.lead_notes(lead_id, text, created_by) values (lid, line, null);
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'payment proof: ' || coalesce(nullif(payline,''),'?') || ' ref ' || coalesce(refn,'?') || mark);
    r := public.wa_apply_stage(lid, p_wa_id, 'payment_receipt', 'Payment to confirm', 'ai_vision_payment', 'med',
           'Payment Verification Needed: payment proof' || coalesce(' of ' || nullif(payline,''), '') || coalesce(' (ref ' || refn || ')', ''), 'vision');
    return 'payment:' || r;
  end if;

  -- identity document
  dt := case lower(coalesce(p_res->>'doc_type',''))
          when 'passport' then 'Passport' when 'id_card' then 'ID card' when 'residence_permit' then 'Residence permit (Permesso di Soggiorno)' when 'visa' then 'Visa' else 'Identity document' end;
  begin   -- structured passenger data (name, number, birth date, expiry) goes into lead_documents (needs docs-setup.sql)
    select path_ into sp from (select storage_path as path_ from public.wa_inbox where wa_id = p_wa_id) q;
    for el in select value from jsonb_array_elements(case when jsonb_typeof(p_res->'passengers') = 'array' then p_res->'passengers' else '[]'::jsonb end) loop
      perform public.doc_save(lid, p_wa_id, sp, el || jsonb_build_object('doc_type', coalesce(el->>'doc_type', p_res->>'doc_type')), 'ai');
    end loop;
    select string_agg(passenger_full_name, ', '), string_agg(to_char(passport_expiry, 'YYYY-MM-DD'), ', '), coalesce(bool_or(passport_expiry_warning), false)
      into names, expd, warn from public.lead_documents where lead_id = lid and source_wa_id = p_wa_id;
  exception when others then
    raise warning 'doc_save failed: %', sqlerrm; names := null; expd := null; warn := false;
  end;
  if names is null then
    select string_agg(left(trim(x), 60), ', ') into names from jsonb_array_elements_text(case when jsonb_typeof(p_res->'names') = 'array' then p_res->'names' else '[]'::jsonb end) x where trim(x) <> '';
  end if;
  line := 'Document received (AI read): ' || dt || ' | name: ' || coalesce(names, 'not readable') || coalesce(' | expires ' || expd, '')
          || case when warn then ' | WARNING: passport expires in less than 6 months!' else '' end;
  insert into public.lead_notes(lead_id, text, created_by) values (lid, line, null);
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'document: ' || dt || ' ' || coalesce(names,'?') || mark);
  r := public.wa_apply_stage(lid, p_wa_id, 'document_received', 'Document Received', 'ai_vision_doc', 'med', 'Document received: ' || dt || coalesce(' - ' || names, '') || case when warn then ' (expires soon!)' else '' end, 'vision');
  -- the file was waiting as "needs review" only because nobody knew what it was: clear that flag now
  perform set_config('app.restoring','1',true);
  update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object('review', false)
   where id = lid and coalesce(data->>'review','false') = 'true' and data->>'reviewMsg' = p_wa_id;
  perform set_config('app.restoring','',true);
  return 'document:' || r;
end $$;
revoke all on function public.wa_media_result(text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_media_result(text,jsonb) to service_role;

-- ======================================== 14 followup-setup.sql ========================================
-- AKAAL CRM: automatic follow-up after a quote (24 hours with no reply). Safe to run again.
-- Run this together with autostage-setup.sql (any order).
--
-- What it does
--  * "Quote Sent" lead gets quoted_at = the moment it became Quote Sent (database trigger, UTC).
--  * Every hour: Quote Sent + quoted_at older than 24h + client has NOT written since -> status "Follow-up",
--    followup_due_at = now, followup_count + 1, note "Auto-moved to Follow-up after 24 hours with no reply".
--  * The crm-followup Edge Function then writes a short AI draft (Punjabi / Hindi / English, same as the client) into suggested_followup.
--  * Client writes again -> timer restarts (done inside wa_ingest in autostage-setup.sql), the normal stage rules/AI look at the message.

alter table public.leads add column if not exists quoted_at          timestamptz;
alter table public.leads add column if not exists followup_due_at    timestamptz;
alter table public.leads add column if not exists followup_count     int not null default 0;
alter table public.leads add column if not exists suggested_followup text;
alter table public.leads add column if not exists followup_lang      text;
alter table public.leads add column if not exists followup_draft_at  timestamptz;

-- leads that are already "Quote Sent" today: start their clock from the last time they were touched
update public.leads set quoted_at = coalesce(updated_at, created_at, now())
 where quoted_at is null and data->>'status' in ('Quote Sent','Follow-up');

-- 1) record / refresh quoted_at whenever the status changes
create or replace function public.leads_followup_track() returns trigger
language plpgsql as $$
declare ns text := new.data->>'status'; os text := case when tg_op = 'UPDATE' then old.data->>'status' else null end;
begin
  if tg_op = 'INSERT' or ns is distinct from os then
    if ns = 'Quote Sent' then
      new.quoted_at := now(); new.followup_due_at := null; new.suggested_followup := null; new.followup_lang := null;
    elsif ns = 'Follow-up' then
      if new.quoted_at is null then new.quoted_at := now(); end if;
    else                                                   -- any other stage: no follow-up pending
      new.followup_due_at := null; new.suggested_followup := null; new.followup_lang := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists leads_followup_track on public.leads;
create trigger leads_followup_track before insert or update on public.leads
  for each row execute function public.leads_followup_track();

create index if not exists leads_quoted_idx on public.leads (quoted_at) where data->>'status' = 'Quote Sent';
create index if not exists leads_followup_idx on public.leads (followup_due_at) where data->>'status' = 'Follow-up';

-- 2) the hourly job (pure SQL, needs no keys)
create or replace function public.followup_run(p_hours int default 24) returns table(lead_id uuid, lead_name text)
language plpgsql security definer set search_path = public as $$
declare r record; nowms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  perform set_config('app.restoring', '1', true);
  for r in
    select l.id, l.data from public.leads l
     where l.data->>'status' = 'Quote Sent'
       and coalesce(l.data->>'closed','false') <> 'true'
       and l.quoted_at is not null and l.quoted_at < now() - make_interval(hours => p_hours)
       and not exists (select 1 from public.wa_inbox w
                        where w.direction = 'in' and w.at > l.quoted_at
                          and (w.lead_id = l.id or (length(coalesce(l.data->>'phone','')) > 5
                               and right(w.phone, 10) = right(regexp_replace(coalesce(l.data->>'phone',''), '\D', '', 'g'), 10))))
     order by l.quoted_at
     limit 200
     for update of l skip locked
  loop
    update public.leads set
        data = data || jsonb_build_object('status', 'Follow-up',
               'autoStage', jsonb_build_object('from','Quote Sent','to','Follow-up','cat','follow_up_timer','rule','followup_24h',
                                               'why','No reply for ' || p_hours || ' hours','src','cron','at', nowms)),
        followup_due_at = now(), followup_count = followup_count + 1, suggested_followup = null
     where id = r.id;
    insert into public.lead_notes(lead_id, text, created_by) values (r.id, 'Auto-moved to Follow-up after ' || p_hours || ' hours with no reply', null);
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (null, 'auto_followup', r.id, coalesce(r.data->>'name',''), 'Quote Sent -> Follow-up (no reply for ' || p_hours || ' hours)');
    lead_id := r.id; lead_name := coalesce(r.data->>'name',''); return next;
  end loop;
  perform set_config('app.restoring', '', true);
end $$;
revoke all on function public.followup_run(int) from public, anon, authenticated;
grant execute on function public.followup_run(int) to service_role;

-- 3) leads that still need an AI draft + the chat the AI should read
create or replace function public.followup_need_draft(p_lead uuid default null, p_limit int default 20) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select l.id as lead, l.data->>'name' as name, l.data->>'route' as route, l.followup_count as n,
           (select coalesce(jsonb_agg(h.t order by h.at), '[]'::jsonb) from (
              select n.text as t, n.created_at as at from public.lead_notes n
               where n.lead_id = l.id and (n.text like 'WhatsApp %') order by n.created_at desc limit 8) h) as chat
      from public.leads l
     where l.data->>'status' = 'Follow-up' and l.suggested_followup is null
       and ((p_lead is null and l.followup_due_at > now() - interval '3 days') or l.id = p_lead)
     order by l.followup_due_at desc nulls last
     limit greatest(1, least(p_limit, 50))
  ) x
$$;
revoke all on function public.followup_need_draft(uuid,int) from public, anon, authenticated;
grant execute on function public.followup_need_draft(uuid,int) to service_role;

create or replace function public.followup_set_draft(p_lead uuid, p_text text, p_lang text default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.restoring', '1', true);
  update public.leads set suggested_followup = left(trim(p_text), 1200), followup_lang = left(coalesce(p_lang,''), 20), followup_draft_at = now()
   where id = p_lead and data->>'status' = 'Follow-up' and coalesce(trim(p_text),'') <> '';
  perform set_config('app.restoring', '', true);
  return found;
end $$;
revoke all on function public.followup_set_draft(uuid,text,text) from public, anon, authenticated;
grant execute on function public.followup_set_draft(uuid,text,text) to service_role;

-- 4) schedule the hourly move with pg_cron (skipped with a notice if pg_cron is not available on your plan)
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'akaal-followup-move';
  perform cron.schedule('akaal-followup-move', '0 * * * *', 'select public.followup_run()');
  raise notice 'pg_cron job akaal-followup-move scheduled (every hour at :00)';
exception when others then
  raise notice 'pg_cron not scheduled (%). Not a problem: the crm-followup function does the same move when it runs.', sqlerrm;
end $$;

-- ======================================== 15 docs-setup.sql ========================================
-- AKAAL CRM: passenger document data (passport OCR) + 6-month expiry warning. Safe to run again.
-- Run together with autostage-setup.sql (any order).
-- NOTE: this table holds passport numbers and dates of birth = sensitive personal data (GDPR). Only logged-in, active staff can read it.
--       Delete a passenger's data (button "Delete" in the CRM) once the booking is finished and you no longer need it.

create or replace function public.safe_date(t text) returns date
language plpgsql immutable as $$
begin
  if t ~ '^\d{4}-\d{2}-\d{2}$' then return t::date; end if;
  return null;
exception when others then return null;
end $$;

create table if not exists public.lead_documents (
  id                      uuid primary key default gen_random_uuid(),
  lead_id                 uuid not null references public.leads(id) on delete cascade,
  passenger_full_name     text,
  surname                 text,
  given_names             text,
  passport_number         text,
  date_of_birth           date,
  passport_expiry         date,
  document_type           text,
  passport_expiry_warning boolean not null default false,
  source_wa_id            text,
  source_path             text,
  extracted_by            text,                 -- 'ai' (read automatically), 'ai-manual' (button), 'manual' (typed by staff)
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists lead_documents_lead_idx on public.lead_documents (lead_id);
create index if not exists lead_documents_exp_idx  on public.lead_documents (passport_expiry);

-- the warning flag: passport expires within 6 months from today (or is already expired)
create or replace function public.lead_documents_flag() returns trigger
language plpgsql as $$
begin
  new.passport_expiry_warning := new.passport_expiry is not null and new.passport_expiry < (current_date + interval '6 months')::date;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists lead_documents_flag on public.lead_documents;
create trigger lead_documents_flag before insert or update on public.lead_documents
  for each row execute function public.lead_documents_flag();

alter table public.lead_documents enable row level security;
drop policy if exists "docs read"   on public.lead_documents;
drop policy if exists "docs insert" on public.lead_documents;
drop policy if exists "docs update" on public.lead_documents;
drop policy if exists "docs delete" on public.lead_documents;
create policy "docs read"   on public.lead_documents for select to authenticated using (public.is_active());
create policy "docs insert" on public.lead_documents for insert to authenticated with check (public.is_active());
create policy "docs update" on public.lead_documents for update to authenticated using (public.is_active()) with check (public.is_active());
create policy "docs delete" on public.lead_documents for delete to authenticated using (public.is_active());
grant select, insert, update, delete on public.lead_documents to authenticated;
grant all on public.lead_documents to service_role;

do $$ begin
  alter publication supabase_realtime add table public.lead_documents;
exception when others then null;   -- already added
end $$;

-- save what the AI read (used by the webhook and by the crm-tools function). Same photo + same name = the row is updated, not duplicated.
create or replace function public.doc_save(p_lead uuid, p_wa text, p_path text, p_p jsonb, p_by text default 'ai') returns uuid
language plpgsql security definer set search_path = public as $$
declare gv text; sv text; fn text; num text; dob date; ex date; dt text; rid uuid;
begin
  gv := nullif(trim(coalesce(p_p->>'given_names','')), ''); sv := nullif(trim(coalesce(p_p->>'surname','')), '');
  fn := nullif(trim(coalesce(nullif(p_p->>'full_name',''), concat_ws(' ', gv, sv))), '');
  num := nullif(upper(regexp_replace(coalesce(p_p->>'doc_number',''), '[^A-Za-z0-9]', '', 'g')), '');
  dob := public.safe_date(p_p->>'dob'); ex := public.safe_date(p_p->>'expiry');
  dt := case lower(coalesce(p_p->>'doc_type',''))
          when 'passport' then 'Passport' when 'id_card' then 'ID card' when 'residence_permit' then 'Residence permit' when 'visa' then 'Visa' else 'Identity document' end;
  if fn is null and num is null and ex is null and dob is null then return null; end if;
  select id into rid from public.lead_documents
   where lead_id = p_lead and coalesce(source_path,'') = coalesce(p_path,'') and coalesce(passenger_full_name,'') = coalesce(fn,'') limit 1;
  if rid is null then
    insert into public.lead_documents(lead_id, passenger_full_name, surname, given_names, passport_number, date_of_birth, passport_expiry, document_type, source_wa_id, source_path, extracted_by)
    values (p_lead, fn, sv, gv, num, dob, ex, dt, p_wa, p_path, p_by) returning id into rid;
  else
    update public.lead_documents set surname = sv, given_names = gv, passport_number = num, date_of_birth = dob, passport_expiry = ex, document_type = dt, extracted_by = p_by where id = rid;
  end if;
  return rid;
end $$;
revoke all on function public.doc_save(uuid,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.doc_save(uuid,text,text,jsonb,text) to service_role;

-- keep the flag right as time passes (called every hour by followup_run if you use the follow-up job; also safe to run by hand)
create or replace function public.docs_refresh_warnings() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.lead_documents set passport_expiry_warning = (passport_expiry is not null and passport_expiry < (current_date + interval '6 months')::date)
   where passport_expiry_warning is distinct from (passport_expiry is not null and passport_expiry < (current_date + interval '6 months')::date);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.docs_refresh_warnings() from public, anon, authenticated;
grant execute on function public.docs_refresh_warnings() to service_role;

-- ======================================== 16 notify-setup.sql ========================================
-- AKAAL GROUP: more pop-up alerts. Run once in Supabase -> SQL Editor. Safe to re-run.
-- (needs alerts-setup.sql to have been run before)

-- 1) When somebody else moves a client that is assigned to you to a new stage, you get a box.
create or replace function public.lead_status_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare na text := coalesce(new.data->>'assigneeId',''); who text;
begin
  if tg_op = 'UPDATE' and na ~ '^[0-9a-fA-F-]{36}$' and na::uuid is distinct from auth.uid()
     and coalesce(old.data->>'status','') <> coalesce(new.data->>'status','') then
    select coalesce(nullif(full_name,''), email, 'Someone') into who from public.profiles where id = auth.uid();
    insert into public.notifications(user_id, lead_id, message, created_by)
    select p.id, new.id, coalesce(who,'WhatsApp auto-sort') || ' moved ' || coalesce(nullif(new.data->>'name',''),'your client') || ' to ' || coalesce(new.data->>'status',''), auth.uid()
    from public.profiles p where p.id = na::uuid and p.active;
  end if;
  return new;
end $$;
drop trigger if exists lead_status_notify on public.leads;
create trigger lead_status_notify after update on public.leads for each row execute function public.lead_status_notify();

-- 2) When the admin puts leave / a holiday for you, you get a box.
create or replace function public.holiday_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('public.holidays') is null then return new; end if;
  if new.user_id is not null and new.user_id is distinct from auth.uid() then
    insert into public.notifications(user_id, message, created_by)
    values (new.user_id, 'Leave added for you: ' || to_char(new.day_from,'DD Mon') || case when new.day_to <> new.day_from then ' - ' || to_char(new.day_to,'DD Mon') else '' end, auth.uid());
  elsif new.user_id is null then
    insert into public.notifications(user_id, message, created_by)
    select p.id, 'Office closed: ' || coalesce(nullif(new.note,''),'holiday') || ' (' || to_char(new.day_from,'DD Mon') || ')', auth.uid()
    from public.profiles p where p.active and p.id is distinct from auth.uid();
  end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.holidays') is not null then
    execute 'drop trigger if exists holiday_notify on public.holidays';
    execute 'create trigger holiday_notify after insert on public.holidays for each row execute function public.holiday_notify()';
  end if;
end $$;

-- 3) System check knows about everything
create or replace function public.crm_health() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select jsonb_build_object(
    'chat_trigger',     exists(select 1 from pg_trigger where tgname='chat_notify' and not tgisinternal),
    'assign_alert',     exists(select 1 from pg_trigger where tgname='leads_audit' and not tgisinternal),
    'status_alert',     exists(select 1 from pg_trigger where tgname='lead_status_notify' and not tgisinternal),
    'wa_inbox',         to_regclass('public.wa_inbox') is not null,
    'wa_ingest',        exists(select 1 from pg_proc where proname='wa_ingest'),
    'vault_items',      to_regclass('public.vault_items') is not null,
    'quick_replies',    to_regclass('public.quick_replies') is not null,
    'notifications',    to_regclass('public.notifications') is not null,
    'online_tracking',  to_regclass('public.presence') is not null and exists(select 1 from pg_proc where proname='work_ping'),
    'holidays',         to_regclass('public.holidays') is not null,
    'auto_sort',        exists(select 1 from pg_proc where proname='wa_classify'),
    'last_incoming',    (select max(created_at) from public.wa_inbox where dir='in'),
    'last_outgoing',    (select max(created_at) from public.wa_inbox where dir='out')
  ) into r;
  return r;
end $$;
revoke all on function public.crm_health() from public;
grant execute on function public.crm_health() to authenticated;

-- ======================================== 17 agency-modules-setup.sql ========================================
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

-- ======================================== 18 register-setup.sql ========================================
-- AKAAL GROUP CRM: Daily Ticket & Void Register (shared by all staff).
-- Run once in Supabase -> SQL Editor. Safe to run again.
-- Needs agency-modules-setup.sql (activity log) to be run before, so alarms and void actions appear in the Activity log.

create table if not exists public.ticket_register (
  id uuid primary key default gen_random_uuid(),
  day date not null,                                   -- office day (local date) the ticket was issued
  seq integer not null default 1,                      -- 1 = first entry of this client that day, 2+ = explicit re-issue
  issued_at timestamptz not null default now(),
  lead_id uuid,
  client_name text not null default '',
  phone text not null default '',
  pnr text not null default '',
  route text not null default '',
  airline text not null default '',
  issued_by uuid,
  status text not null default 'Issued' check (status in ('Issued','Void Pending','Voided')),
  void_reason text not null default '',
  void_marked_by uuid,
  void_marked_at timestamptz,
  voided_by uuid,
  voided_at timestamptz
);
-- ===== update (payment status: Cash Paid / Payment Pending / Paid) - safe to run again =====
alter table public.ticket_register add column if not exists pay_status text not null default 'Payment Pending';
alter table public.ticket_register add column if not exists pay_marked_by uuid;
alter table public.ticket_register add column if not exists pay_marked_at timestamptz;
alter table public.ticket_register add column if not exists src text not null default '';          -- 'pdf' = read from the ticket PDF sent to the client
alter table public.ticket_register add column if not exists src_note text not null default '';     -- id of that WhatsApp message
alter table public.ticket_register add column if not exists price numeric(10,2);                  -- ticket price in EUR (typed by staff)
alter table public.ticket_register add column if not exists pur_price numeric(10,2);                -- purchase price from the consolidator (typed by staff)
alter table public.ticket_register add column if not exists consolidator text not null default '';  -- consolidator / supplier name (typed by staff)
alter table public.ticket_register add column if not exists details jsonb;                       -- Ticket Maker: passengers, ticket numbers, flights (so the client ticket can be re-opened and printed)
alter table public.ticket_register drop constraint if exists ticket_register_pay_check;
alter table public.ticket_register add constraint ticket_register_pay_check check (pay_status in ('Payment Pending','Cash Paid','Paid'));

create unique index if not exists ticket_register_lead_day_idx on public.ticket_register (lead_id, day, seq);
create index if not exists ticket_register_day_idx on public.ticket_register (day desc, issued_at desc);

alter table public.ticket_register enable row level security;
drop policy if exists "reg read"   on public.ticket_register;
drop policy if exists "reg insert" on public.ticket_register;
drop policy if exists "reg update" on public.ticket_register;
drop policy if exists "reg delete" on public.ticket_register;
create policy "reg read"   on public.ticket_register for select to authenticated using (public.is_active());
create policy "reg insert" on public.ticket_register for insert to authenticated with check (public.is_active());
create policy "reg update" on public.ticket_register for update to authenticated using (public.is_active()) with check (public.is_active());
create policy "reg delete" on public.ticket_register for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.ticket_register to authenticated;
revoke all on public.ticket_register from anon;

-- live updates: when one staff member marks a void, everybody sees it at once
do $$ begin
  alter publication supabase_realtime add table public.ticket_register;
exception when duplicate_object then null;
         when undefined_object then null;
end $$;

-- ======================================== 19 ai-intent-setup.sql ========================================
-- AKAAL GROUP: AI intent tag for every incoming WhatsApp text (Air Suvidha / refund / date change / name-SSR / visa / package / new booking).
-- Run in Supabase -> SQL Editor AFTER autostage-setup.sql. Safe to re-run. It only adds a TAG (lead data "aiIntent"); it never moves a stage.

create or replace function public.wa_ai_intent_ctx(p_wa_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select lead_id, body, direction into r from public.wa_inbox where wa_id = p_wa_id;
  if r.lead_id is null or r.direction is distinct from 'in' then return null; end if;
  return jsonb_build_object('lead', r.lead_id, 'text', r.body,
    'history', (select coalesce(jsonb_agg(x.text order by x.at desc), '[]'::jsonb)
                from (select text, created_at as at from public.lead_notes where lead_id = r.lead_id order by created_at desc limit 6) x));
end $$;
revoke all on function public.wa_ai_intent_ctx(text) from public, anon, authenticated;
grant execute on function public.wa_ai_intent_ctx(text) to service_role;

create or replace function public.wa_ai_intent_set(p_wa_id text, p_cat text, p_conf numeric, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id;
  if lid is null then return 'no lead'; end if;
  if p_cat not in ('air_suvidha_e_arrival','refund_request','date_reissue_change','name_ssr_request','visa_evisa_request','tour_package_inquiry','new_booking_inquiry') then return 'ignored'; end if;  -- general_other never overwrites an earlier tag
  if coalesce(p_conf,0) <= 0.6 then return 'low confidence'; end if;
  update public.leads set data = data
      || jsonb_build_object('aiIntent', jsonb_build_object('cat', p_cat, 'conf', p_conf, 'reason', left(coalesce(p_reason,''),160), 'at', (extract(epoch from now())*1000)::bigint))
      || jsonb_build_object('aiReq', coalesce(data->'aiReq', '{}'::jsonb) || jsonb_build_object(p_cat, jsonb_build_object('conf', p_conf, 'at', (extract(epoch from now())*1000)::bigint)))   -- every kind keeps its own open request (Air Suvidha AND Visa can be open at once)
    where id = lid;
  return 'tagged';
end $$;
revoke all on function public.wa_ai_intent_set(text,text,numeric,text) from public, anon, authenticated;
grant execute on function public.wa_ai_intent_set(text,text,numeric,text) to service_role;

-- ======================================== 20 receipts-setup.sql ========================================
-- PAYMENT RECEIPTS module. Run once in Supabase -> SQL Editor (after autostage-setup.sql and register-setup.sql).
-- Needs the existing functions public.is_active() and public.is_admin(), and the tables wa_inbox, leads, crm_settings.

create table if not exists public.payment_receipts (
  id               uuid primary key default gen_random_uuid(),
  wa_id            text unique,                         -- WhatsApp message id: one receipt per message, never twice
  lead_id          uuid references public.leads(id) on delete set null,
  client_phone     text not null default '',
  client_name      text not null default '',
  bank             text not null default 'Other',          -- folder: BPER | UniCredit | Western Union | MoneyGram | Other
  bank_manual      boolean not null default false,       -- staff corrected the bank by hand: automatic re-check leaves it alone
  amount           numeric(12,2),
  currency         text not null default 'EUR',
  receipt_date     date,                                 -- date printed on the receipt (or the day it arrived if not readable)
  received_at      timestamptz not null default now(),   -- when the client sent it
  received_day     date not null default ((now() at time zone 'Europe/Rome')::date),   -- the daily folder (Italy time)
  file_path        text,                                 -- Storage bucket "screenshots", e.g. wa/in/wamid.xxx.jpg
  mime_type        text,
  file_name        text,
  payer_name       text,
  beneficiary_name text,
  beneficiary_iban text,
  beneficiary_bank text,                                 -- name of the receiver's bank as printed (e.g. UNICREDIT SPA)
  provider         text,                                 -- payment system printed on the proof (Western Union, MoneyGram, Postepay, PayPal ...), null for a normal bank transfer
  reference        text,
  confidence       text,
  possible_dup     boolean not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists pr_day_bank_idx   on public.payment_receipts (received_day, bank);
create index if not exists pr_rdate_bank_idx on public.payment_receipts (receipt_date, bank);
create index if not exists pr_lead_idx       on public.payment_receipts (lead_id);
create index if not exists pr_phone_idx      on public.payment_receipts (client_phone);
create index if not exists pr_ref_idx        on public.payment_receipts (reference) where reference is not null;

alter table public.payment_receipts add column if not exists beneficiary_bank text;
alter table public.payment_receipts add column if not exists provider text;
-- manual check: the AI flags a receipt it is not sure about; staff look at the file and press "Verified"
alter table public.payment_receipts add column if not exists needs_review boolean not null default false;
alter table public.payment_receipts add column if not exists review_reason text;
alter table public.payment_receipts add column if not exists verified boolean not null default false;
alter table public.payment_receipts add column if not exists verified_by text;
alter table public.payment_receipts add column if not exists verified_at timestamptz;
create index if not exists pr_review_idx on public.payment_receipts (received_at) where needs_review and not verified;
alter table public.payment_receipts drop constraint if exists payment_receipts_bank_check;
alter table public.payment_receipts add constraint payment_receipts_bank_check check (bank in ('BPER','UniCredit','Western Union','MoneyGram','Other'));

-- access rights (RLS below decides which rows)
grant select, update, delete on public.payment_receipts to authenticated;
revoke all on public.payment_receipts from anon;
grant all on public.payment_receipts to service_role;
alter table public.payment_receipts enable row level security;
drop policy if exists "pr read"   on public.payment_receipts;
drop policy if exists "pr update" on public.payment_receipts;
drop policy if exists "pr delete" on public.payment_receipts;
create policy "pr read"   on public.payment_receipts for select to authenticated using (public.is_active());
create policy "pr update" on public.payment_receipts for update to authenticated using (public.is_active()) with check (public.is_active());   -- fix bank / amount by hand
create policy "pr delete" on public.payment_receipts for delete to authenticated using (public.is_admin());
-- no INSERT policy for staff: rows are created only by the webhook (service role) through pr_record()

-- live updates in the CRM
alter table public.payment_receipts replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='payment_receipts') then
    alter publication supabase_realtime add table public.payment_receipts;
  end if;
end $$;

-- ===== our two bank accounts (set by an admin in the CRM: Receipts -> Bank settings) =====
-- pr_bper_iban / pr_uni_iban : last 4-6 characters of OUR IBAN (e.g. 1234 or 4A1234); several accounts: separate with ;
-- pr_bper_name / pr_uni_name : name(s) of the account holder as printed on transfers; several names separated by ;
insert into public.crm_settings(key,value) values ('pr_bper_iban',''),('pr_bper_name',''),('pr_uni_iban',''),('pr_uni_name','') on conflict (key) do nothing;

-- starting values taken from your real receipts (only filled where still empty; change them any time in the CRM: Receipts -> Bank settings)
update public.crm_settings set value = 'AK GROUP SRL'     where key = 'pr_bper_name' and value = '';
update public.crm_settings set value = '920624'           where key = 'pr_bper_iban' and value = '';
update public.crm_settings set value = 'AKAAL GROUP SNC'  where key = 'pr_uni_name'  and value = '';
update public.crm_settings set value = '7312337'          where key = 'pr_uni_iban'  and value = '';

create or replace function public.pr_settings_get() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_object_agg(key, value) from public.crm_settings where key like 'pr\_%'), '{}'::jsonb);
end $$;
create or replace function public.pr_settings_set(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  foreach k in array array['pr_bper_iban','pr_bper_name','pr_uni_iban','pr_uni_name'] loop
    if p ? k then insert into public.crm_settings(key,value) values (k, left(trim(coalesce(p->>k,'')), 200)) on conflict (key) do update set value = excluded.value; end if;
  end loop;
end $$;
revoke all on function public.pr_settings_get() from public, anon;  grant execute on function public.pr_settings_get() to authenticated;
revoke all on function public.pr_settings_set(jsonb) from public, anon; grant execute on function public.pr_settings_set(jsonb) to authenticated;

-- ===== helpers =====
create or replace function public.pr_norm(t text) returns text language sql immutable as $$ select regexp_replace(lower(coalesce(t,'')), '[^a-z0-9]', '', 'g') $$;

-- which of OUR banks received the money?   (a transfer to somebody else's account at the same bank must NOT land in our folders)
--  1) the end of OUR IBAN as typed in Bank settings (several endings can be separated by ; or ,)
--  2) the receiver's bank says UniCredit / BPER (printed bank name, BIC or the bank code inside the IBAN: UniCredit 02008, BPER 05387)
--     AND the account holder is us: name contains "akaal" or one of the holder names from Bank settings
--  3) only the holder name: used only when it points to exactly one of the two banks
-- everything else = Other (staff can move it with the Bank dropdown)
drop function if exists public.pr_bank(text, text);
drop function if exists public.pr_bank(text, text, text);
drop function if exists public.pr_bank(text, text, text, text);
create or replace function public.pr_bank(p_iban text, p_name text, p_bank text default null, p_provider text default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare iban text := upper(regexp_replace(coalesce(p_iban,''), '[^A-Za-z0-9]', '', 'g')); nm text := public.pr_norm(p_name); bk text := public.pr_norm(p_bank); pv text := public.pr_norm(p_provider);
        bi text := coalesce((select value from public.crm_settings where key='pr_bper_iban'),'');
        ui text := coalesce((select value from public.crm_settings where key='pr_uni_iban'),'');
        bn text := coalesce((select value from public.crm_settings where key='pr_bper_name'),'');
        un text := coalesce((select value from public.crm_settings where key='pr_uni_name'),'');
        x text; own boolean := false; nb boolean := false; nu boolean := false;
begin
  -- money-transfer services get their own folder
  if pv like '%westernunion%' or pv = 'wu' then return 'Western Union'; end if;
  if pv like '%moneygram%' then return 'MoneyGram'; end if;
  if iban <> '' then
    for x in select upper(regexp_replace(s, '[^A-Za-z0-9]', '', 'g')) from unnest(regexp_split_to_array(bi, '[;,]')) s loop if length(x) >= 3 and right(iban, length(x)) = x then return 'BPER'; end if; end loop;
    for x in select upper(regexp_replace(s, '[^A-Za-z0-9]', '', 'g')) from unnest(regexp_split_to_array(ui, '[;,]')) s loop if length(x) >= 3 and right(iban, length(x)) = x then return 'UniCredit'; end if; end loop;
  end if;
  if nm <> '' then
    for x in select public.pr_norm(s) from unnest(string_to_array(bn, ';')) s loop if length(x) >= 4 and (nm like '%' || x || '%' or x like '%' || nm || '%') then nb := true; end if; end loop;
    for x in select public.pr_norm(s) from unnest(string_to_array(un, ';')) s loop if length(x) >= 4 and (nm like '%' || x || '%' or x like '%' || nm || '%') then nu := true; end if; end loop;
    own := nm like '%akaal%' or nm like '%akgroup%' or nb or nu;
  end if;
  if own then
    if bk like '%unicredit%' or bk like '%uncritm%' or iban ~ '^IT[0-9]{2}[A-Z]02008' then return 'UniCredit'; end if;
    if bk like '%bper%' or bk like '%bpmoit%' or iban ~ '^IT[0-9]{2}[A-Z]05387' then return 'BPER'; end if;
    if nb and not nu then return 'BPER'; end if;
    if nu and not nb then return 'UniCredit'; end if;
  end if;
  return 'Other';
end $$;

-- "1.234,56"  "1,234.56"  "450,00"  "450.00"  "EUR 450"  "1.250"  -> numeric
create or replace function public.pr_num(t text) returns numeric language plpgsql immutable as $$
declare s text := regexp_replace(coalesce(t,''), '[^0-9.,]', '', 'g'); lc int; ld int;
begin
  if s = '' then return null; end if;
  lc := length(s) - length(replace(s, ',', '')); ld := length(s) - length(replace(s, '.', ''));
  if lc > 0 and ld > 0 then
    if strpos(reverse(s), ',') < strpos(reverse(s), '.') then s := replace(replace(s, '.', ''), ',', '.');   -- 1.234,56
    else s := replace(s, ',', ''); end if;                                                                       -- 1,234.56
  elsif lc > 0 then
    if lc = 1 and s ~ ',[0-9]{1,2}$' then s := replace(s, ',', '.'); else s := replace(s, ',', ''); end if;
  elsif ld > 0 then
    if ld > 1 or s ~ '^[0-9]{1,3}\.[0-9]{3}$' then s := replace(s, '.', ''); end if;                              -- 1.250 = 1250
  end if;
  begin return round(s::numeric, 2); exception when others then return null; end;
end $$;

create or replace function public.pr_date(t text) returns date language plpgsql immutable as $$
declare s text := trim(coalesce(t,'')); m text[];
begin
  m := regexp_match(s, '(20[0-9]{2})-([0-9]{1,2})-([0-9]{1,2})');
  if m is not null then begin return make_date(m[1]::int, m[2]::int, m[3]::int); exception when others then null; end; end if;
  m := regexp_match(s, '([0-9]{1,2})[/.\-]([0-9]{1,2})[/.\-](20[0-9]{2}|[0-9]{2})\y');
  if m is not null then begin return make_date(case when length(m[3]) = 2 then 2000 + m[3]::int else m[3]::int end, m[2]::int, m[1]::int); exception when others then null; end; end if;
  -- "lunedì 07 dicembre 2026", "7 Dec 2026", "07 gen. 2027"
  m := regexp_match(lower(s), '([0-9]{1,2})\s+([a-zà-ú]{3,})\.?\s+(20[0-9]{2})');
  if m is not null then
    declare mon int := (jsonb_build_object('gen',1,'jan',1,'feb',2,'mar',3,'apr',4,'mag',5,'may',5,'giu',6,'jun',6,'lug',7,'jul',7,'ago',8,'aug',8,'set',9,'sep',9,'ott',10,'oct',10,'nov',11,'dic',12,'dec',12)->>left(m[2],3))::int;
    begin
      if mon is not null then return make_date(m[3]::int, mon, m[1]::int); end if;
    exception when others then null; end;
  end if;
  return null;
end $$;

-- ===== called by the webhook after the AI read the file =====
create or replace function public.pr_record(p_wa_id text, p_res jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare w record; ld jsonb; kind text := lower(coalesce(p_res->>'kind','')); conf text := lower(coalesce(p_res->>'confidence','low'));
        amt numeric; cur text; rd date; ben_i text; ben_n text; ref text; bk text; dup boolean := false; rid uuid; rday date; why text[] := '{}'; leg text := lower(coalesce(p_res->>'legibility',''));
begin
  if kind <> 'payment' then return 'not a receipt'; end if;   -- a payment the AI is unsure about is still saved, but flagged for manual check
  select * into w from public.wa_inbox where wa_id = p_wa_id and direction = 'in';
  if not found then return 'no message'; end if;
  if exists (select 1 from public.payment_receipts where wa_id = p_wa_id) then return 'duplicate'; end if;
  if coalesce(w.storage_path,'') = '' then return 'no file'; end if;
  select data into ld from public.leads where id = w.lead_id;
  amt := public.pr_num(p_res->>'amount');
  cur := coalesce(nullif(upper(left(regexp_replace(coalesce(p_res->>'currency',''), '[^A-Za-z]', '', 'g'), 3)), ''), 'EUR');
  rday := (w.at at time zone 'Europe/Rome')::date;
  rd := coalesce(public.pr_date(p_res->>'date'), rday);
  if rd > rday + 1 or rd < rday - 400 then rd := rday; end if;      -- unreadable / absurd date: use the day it arrived
  ben_i := nullif(upper(regexp_replace(coalesce(p_res->>'beneficiary_iban',''), '[^A-Za-z0-9]', '', 'g')), '');
  ben_n := nullif(left(trim(coalesce(p_res->>'beneficiary_name','')), 120), '');
  ref := nullif(left(trim(coalesce(p_res->>'reference','')), 60), '');
  bk := public.pr_bank(ben_i, ben_n, p_res->>'beneficiary_bank', p_res->>'provider');
  if ref is not null and exists (select 1 from public.payment_receipts where reference = ref and amount is not distinct from amt) then dup := true; end if;
  -- when must a person check it?  (any reason below = "Needs check", and it stays out of the bank totals until verified)
  if amt is null then why := array_append(why, ('amount not readable')::text); elsif amt <= 0 then why := array_append(why, ('amount is zero')::text); elsif amt >= 3000 then why := array_append(why, ('big amount, check it')::text); end if;
  if conf <> 'high' then why := array_append(why, (('AI confidence: ' || conf))::text); end if;
  if leg in ('partly','poor') then why := array_append(why, (('receipt is ' || case when leg = 'poor' then 'hard to read' else 'only partly readable' end))::text); end if;
  if bk = 'Other' and ben_i is null and ben_n is null then why := array_append(why, ('receiver not found')::text); end if;
  if p_res->>'date' is null or public.pr_date(p_res->>'date') is null then why := array_append(why, ('date not readable')::text); end if;
  if dup then why := array_append(why, ('possible duplicate')::text); end if;
  insert into public.payment_receipts(wa_id, lead_id, client_phone, client_name, bank, amount, currency, receipt_date, received_at, received_day, file_path, mime_type, file_name,
                                      payer_name, beneficiary_name, beneficiary_iban, beneficiary_bank, provider, reference, confidence, possible_dup, needs_review, review_reason)
  values (p_wa_id, w.lead_id, coalesce(w.phone,''), coalesce(nullif(ld->>'name',''), nullif(p_res->>'payer_name',''), ''), bk, amt, cur, rd, w.at, rday, w.storage_path, w.mime_type, w.file_name,
          nullif(left(trim(coalesce(p_res->>'payer_name','')), 120), ''), ben_n, ben_i, nullif(left(trim(coalesce(p_res->>'beneficiary_bank','')), 80), ''), nullif(left(trim(coalesce(p_res->>'provider','')), 60), ''), ref, conf, dup, coalesce(array_length(why,1),0) > 0, nullif(array_to_string(why, '; '), ''))
  returning id into rid;
  return 'saved:' || bk;
end $$;
revoke all on function public.pr_record(text,jsonb) from public, anon, authenticated;
grant execute on function public.pr_record(text,jsonb) to service_role;

-- admin: after typing / changing the bank details, re-sort all receipts that were NOT corrected by hand
create or replace function public.pr_reclassify() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.payment_receipts set bank = public.pr_bank(beneficiary_iban, beneficiary_name, beneficiary_bank, provider) where not bank_manual and bank is distinct from public.pr_bank(beneficiary_iban, beneficiary_name, beneficiary_bank, provider);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.pr_reclassify() from public, anon; grant execute on function public.pr_reclassify() to authenticated;

-- one-time: old receipts that have no readable amount or low confidence also go to the "Needs check" list (safe to run again)
update public.payment_receipts set needs_review = true,
       review_reason = coalesce(review_reason, case when amount is null then 'amount not readable' else 'AI confidence: low' end)
 where not needs_review and not verified and (amount is null or amount <= 0 or lower(coalesce(confidence,'')) = 'low');

-- ======================================== 21 whatsapp-rich-setup.sql ========================================
-- WhatsApp RICH CHAT: quoted replies, reactions, message type, raw payload. Run once in Supabase -> SQL Editor. Safe to run again.
-- (Photos / PDFs / voice notes / ticks / edits already work: autostage-setup.sql. Nothing of that is changed here.)
alter table public.lead_notes add column if not exists msg_type    text;    -- WhatsApp message.type: text, image, video, sticker, contacts, interactive, ... (also "template")
alter table public.lead_notes add column if not exists reply_to    text;    -- wa_id of the message this one answers (WhatsApp context.id)
alter table public.lead_notes add column if not exists quote_text  text;    -- short copy of that message (shown if the original is not loaded)
alter table public.lead_notes add column if not exists reactions   jsonb;   -- {"in":"👍","out":"❤️"}  one emoji per side, like WhatsApp
alter table public.lead_notes add column if not exists raw_payload jsonb;   -- the original WhatsApp message JSON (not text/photo/voice) for inspection, e.g. unsupported types

-- set after the message was saved (webhook for incoming, whatsapp-send for outgoing)
create or replace function public.wa_set_meta(p_wa_id text, p_type text, p_reply_to text default null, p_raw jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare q text;
begin
  if coalesce(p_reply_to,'') <> '' then
    select left(regexp_replace(regexp_replace(coalesce(text,''), '^WhatsApp . ', ''), '\s+', ' ', 'g'), 140) into q
      from public.lead_notes where wa_id = p_reply_to limit 1;
  end if;
  update public.lead_notes
     set msg_type = coalesce(nullif(p_type,''), msg_type), reply_to = coalesce(nullif(p_reply_to,''), reply_to), quote_text = coalesce(q, quote_text),
         raw_payload = coalesce(p_raw, raw_payload)
   where wa_id = p_wa_id;
end $$;
revoke all on function public.wa_set_meta(text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_set_meta(text,text,text,jsonb) to service_role;

-- an emoji reaction on a message (p_dir 'in' = client reacted, 'out' = we reacted). Empty emoji removes it.
create or replace function public.wa_react(p_target text, p_dir text, p_emoji text) returns text
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_dir not in ('in','out') or coalesce(p_target,'') = '' then return 'bad'; end if;
  update public.lead_notes
     set reactions = case when coalesce(p_emoji,'') = '' then nullif(coalesce(reactions,'{}'::jsonb) - p_dir, '{}'::jsonb)
                          else coalesce(reactions,'{}'::jsonb) || jsonb_build_object(p_dir, left(p_emoji, 16)) end
   where wa_id = p_target;
  get diagnostics n = row_count;
  return case when n > 0 then 'ok' else 'not found' end;
end $$;
revoke all on function public.wa_react(text,text,text) from public, anon, authenticated;
grant execute on function public.wa_react(text,text,text) to service_role;

-- ======================================== 22 whatsapp-calls-setup.sql ========================================
-- WhatsApp Cloud API calling: run once in Supabase -> SQL Editor
create table if not exists public.whatsapp_calls (
  id               uuid primary key default gen_random_uuid(),
  call_id          text not null unique,                 -- Meta call id ("wacid....")
  client_phone     text not null default '',
  client_name      text not null default '',
  lead_id          uuid,
  direction        text not null default 'inbound' check (direction in ('inbound','outbound')),
  status           text not null default 'ringing',      -- ringing | calling | accepting | in_progress | completed | missed | rejected | failed
  sdp_offer        text,
  sdp_answer       text,
  answered_by      uuid references auth.users(id),
  duration_seconds integer not null default 0,
  end_reason       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists whatsapp_calls_created_idx on public.whatsapp_calls (created_at desc);
create index if not exists whatsapp_calls_phone_idx   on public.whatsapp_calls (client_phone);

create or replace function public.whatsapp_calls_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists whatsapp_calls_touch on public.whatsapp_calls;
create trigger whatsapp_calls_touch before update on public.whatsapp_calls for each row execute function public.whatsapp_calls_touch();

-- RLS: every ACTIVE staff member can READ (needed for Realtime). Nobody can write from the browser; only the Vercel functions (service role) write.
alter table public.whatsapp_calls enable row level security;
drop policy if exists "staff read calls" on public.whatsapp_calls;
create policy "staff read calls" on public.whatsapp_calls for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.active));

-- Realtime
alter table public.whatsapp_calls replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='whatsapp_calls') then
    alter publication supabase_realtime add table public.whatsapp_calls;
  end if;
end $$;

-- ======================================== 23 zadarma_setup.sql ========================================
-- ZADARMA VoIP: call log + chat timeline. Run once in Supabase -> SQL Editor.
-- Needs: public.is_active(), tables leads, lead_notes, profiles (all exist in the CRM already).

-- 1) which Zadarma extension belongs to which staff member (login looks like 123456-100 = PBX id - extension)
alter table public.profiles add column if not exists zadarma_sip text;
-- example (admin, once per person):
--   update public.profiles set zadarma_sip = '123456-100' where email = 'staff@example.com';

-- 2) the call log
create table if not exists public.call_logs (
  id               uuid primary key default gen_random_uuid(),
  pbx_call_id      text not null unique,                 -- Zadarma call id: one row per call, events update it
  phone            text not null default '',             -- the CLIENT's number (digits only, with country code)
  lead_id          uuid references public.leads(id) on delete set null,
  client_name      text not null default '',
  direction        text not null default 'inbound' check (direction in ('inbound','outbound')),
  status           text not null default 'ringing' check (status in ('ringing','answered','missed','voicemail')),
  disposition      text,                                 -- raw Zadarma result: answered / busy / cancel / no answer / failed ...
  extension        text,                                 -- staff extension that answered (inbound) or placed the call (outbound)
  duration_sec     integer not null default 0,
  call_id_with_rec text,                                 -- Zadarma id of the recording
  recording_url    text,                                 -- temporary link, renewed from the chat card when it expires
  recording_until  timestamptz,
  started_at       timestamptz not null default now(),
  answered_at      timestamptz,
  ended_at         timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists call_logs_phone_idx   on public.call_logs (right(phone, 10), created_at desc);
create index if not exists call_logs_lead_idx    on public.call_logs (lead_id, created_at desc);
create index if not exists call_logs_created_idx on public.call_logs (created_at desc);

-- 3) access: staff may only READ. Rows are written by the webhook (service role) through zd_event().
grant select on public.call_logs to authenticated;
revoke all on public.call_logs from anon;
grant all on public.call_logs to service_role;
alter table public.call_logs enable row level security;
drop policy if exists "calls read" on public.call_logs;
create policy "calls read" on public.call_logs for select to authenticated using (public.is_active());

alter table public.call_logs replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='call_logs') then
    alter publication supabase_realtime add table public.call_logs;
  end if;
end $$;

-- 4) called by api/zadarma-webhook.js for every Zadarma event
create or replace function public.zd_digits(p text) returns text language sql immutable as $$
  select case when left(trim(coalesce(p,'')), 2) = '00' then substr(regexp_replace(coalesce(p,''), '\D', '', 'g'), 3)
              else regexp_replace(coalesce(p,''), '\D', '', 'g') end
$$;

create or replace function public.zd_event(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  ev   text := upper(coalesce(p->>'event',''));
  cid  text := nullif(trim(coalesce(p->>'pbx_call_id','')), '');
  ext  text := nullif(regexp_replace(coalesce(p->>'internal',''), '\D', '', 'g'), '');
  ph   text; dir text; k text; lid uuid; nm text; r public.call_logs;
  disp text; dur int; st text; shown text; arrow text;
begin
  if cid is null then return 'no call id'; end if;
  if ev not in ('NOTIFY_START','NOTIFY_INTERNAL','NOTIFY_ANSWER','NOTIFY_END','NOTIFY_OUT_START','NOTIFY_OUT_END','NOTIFY_RECORD') then return 'ignored'; end if;

  if ev in ('NOTIFY_OUT_START','NOTIFY_OUT_END') then dir := 'outbound'; ph := public.zd_digits(p->>'destination');
  else dir := 'inbound'; ph := public.zd_digits(p->>'caller_id'); end if;

  -- the first event of a call creates the row; later events only update it
  select * into r from public.call_logs where pbx_call_id = cid;
  if not found then
    -- an ANSWER of an outgoing call has the staff extension as caller_id and the client in destination
    if ev = 'NOTIFY_ANSWER' and length(ph) <= 6 and length(public.zd_digits(p->>'destination')) > 6 then dir := 'outbound'; ph := public.zd_digits(p->>'destination'); end if;
    insert into public.call_logs(pbx_call_id, phone, direction, extension) values (cid, ph, dir, case when dir = 'outbound' then ext else null end)
    on conflict (pbx_call_id) do nothing;
    select * into r from public.call_logs where pbx_call_id = cid;
  end if;

  -- match the client: newest OPEN lead with this number, else the newest lead of any kind
  if r.lead_id is null and length(right(r.phone, 10)) >= 6 then
    k := right(r.phone, 10);
    select id, data->>'name' into lid, nm from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
       and coalesce(data->>'closed','false') <> 'true' and coalesce(data->>'status','') not in ('Info','Cancelled')
     order by created_at desc limit 1;
    if lid is null then
      select id, data->>'name' into lid, nm from public.leads
       where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k order by created_at desc limit 1;
    end if;
    if lid is not null then update public.call_logs set lead_id = lid, client_name = coalesce(nm,'') where id = r.id; r.lead_id := lid; end if;
  end if;

  if ev = 'NOTIFY_ANSWER' then
    update public.call_logs set status = 'answered', answered_at = coalesce(answered_at, now()), extension = coalesce(ext, extension)
     where id = r.id and ended_at is null;
    return 'answered';
  elsif ev = 'NOTIFY_RECORD' then
    update public.call_logs set call_id_with_rec = coalesce(nullif(p->>'call_id_with_rec',''), call_id_with_rec) where id = r.id;
    return 'record';
  elsif ev in ('NOTIFY_END','NOTIFY_OUT_END') then
    disp := lower(coalesce(p->>'disposition',''));
    dur  := coalesce(nullif(regexp_replace(coalesce(p->>'duration',''), '\D', '', 'g'), '')::int, 0);
    st   := case when disp = 'answered' or (r.status = 'answered' and disp = '') then 'answered' else 'missed' end;
    update public.call_logs set status = st, disposition = nullif(disp,''), duration_sec = case when st = 'answered' then dur else 0 end,
           extension = coalesce(ext, extension), ended_at = now(),
           call_id_with_rec = case when coalesce(p->>'is_recorded','0') = '1' then coalesce(nullif(p->>'call_id_with_rec',''), call_id_with_rec) else call_id_with_rec end
     where id = r.id;
    -- one clean line in the client's chat (once per call)
    if r.lead_id is not null and not exists (select 1 from public.lead_notes where wa_id = 'zd:' || cid) then
      arrow := case when r.direction = 'outbound' then chr(8599) else chr(8601) end;
      shown := chr(128222) || ' Call ' || arrow || ' ' ||
               case when st = 'answered' then 'answered' || case when dur > 0 then ' ' || (dur / 60) || ':' || lpad((dur % 60)::text, 2, '0') else '' end
                    when r.direction = 'outbound' then 'no answer' else 'MISSED' end;
      perform set_config('app.restoring', '1', true);      -- keeps the activity log free of one "note" line per call
      insert into public.lead_notes(lead_id, text, wa_id) values (r.lead_id, shown, 'zd:' || cid);
      perform set_config('app.restoring', '', true);
    end if;
    return 'ended:' || st;
  end if;
  return 'ok';
end $$;
revoke all on function public.zd_event(jsonb) from public, anon, authenticated;
grant execute on function public.zd_event(jsonb) to service_role;

-- recording link (set by the webhook after NOTIFY_RECORD, or by the chat card "renew link")
create or replace function public.zd_record(p_cid text, p_url text, p_until timestamptz) returns void
language sql security definer set search_path = public as $$
  update public.call_logs set recording_url = p_url, recording_until = p_until where pbx_call_id = p_cid or call_id_with_rec = p_cid
$$;
revoke all on function public.zd_record(text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.zd_record(text,text,timestamptz) to service_role;

-- ======================================== 24 zadarma-calls-setup.sql ========================================
-- ZADARMA CALLS -> CRM + AUTO WHATSAPP.  Run once in Supabase -> SQL Editor, AFTER zadarma_setup.sql (it replaces zd_event and adds the rest).
-- Safe to run again. Nothing is deleted.

alter table public.call_logs add column if not exists did         text;          -- the number the client called (called_did)
alter table public.call_logs add column if not exists summary     text;          -- 2-line AI summary of the recording
alter table public.call_logs add column if not exists wa_msg_id   text;          -- id of the automatic WhatsApp template sent after this call
alter table public.call_logs add column if not exists wa_error    text;
create index if not exists call_logs_wamsg_idx on public.call_logs (wa_msg_id) where wa_msg_id is not null;

-- phone -> E.164 digits (no "+"). "+39333.." and "0039333.." keep their country code; a number written WITHOUT one gets the default (39 = Italy, change below)
create or replace function public.zd_e164(p text, cc text default '39') returns text language sql immutable as $$
  select case
    when length(d) < 7 then d                                              -- internal extension, leave alone
    when left(trim(coalesce(p,'')), 1) = '+' or left(trim(coalesce(p,'')), 2) = '00' then d
    when length(d) <= 10 and left(d, length(cc)) <> cc then cc || d        -- national number without country code
    else d end
  from (select public.zd_digits(p) as d) x
$$;

create or replace function public.zd_event(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  ev   text := upper(coalesce(p->>'event',''));
  cid  text := nullif(trim(coalesce(p->>'pbx_call_id','')), '');
  ext  text := nullif(regexp_replace(coalesce(p->>'internal',''), '\D', '', 'g'), '');
  ph   text; dir text; k text; lid uuid; nm text; r public.call_logs;
  disp text; dur int; st text; shown text; nl boolean := false; wnm text;
begin
  if cid is null then return 'no call id'; end if;
  if ev not in ('NOTIFY_START','NOTIFY_INTERNAL','NOTIFY_ANSWER','NOTIFY_END','NOTIFY_OUT_START','NOTIFY_OUT_END','NOTIFY_RECORD') then return 'ignored'; end if;

  if ev in ('NOTIFY_OUT_START','NOTIFY_OUT_END') then dir := 'outbound'; ph := public.zd_e164(p->>'destination');
  else dir := 'inbound'; ph := public.zd_e164(p->>'caller_id'); end if;

  -- the first event of a call creates the row; later events only update it
  select * into r from public.call_logs where pbx_call_id = cid;
  if not found then
    -- an ANSWER of an outgoing call has the staff extension as caller_id and the client in destination
    if ev = 'NOTIFY_ANSWER' and length(ph) <= 6 and length(public.zd_digits(p->>'destination')) > 6 then dir := 'outbound'; ph := public.zd_e164(p->>'destination'); end if;
    insert into public.call_logs(pbx_call_id, phone, direction, extension) values (cid, ph, dir, case when dir = 'outbound' then ext else null end)
    on conflict (pbx_call_id) do nothing;
    select * into r from public.call_logs where pbx_call_id = cid;
  end if;

  -- match the client: newest OPEN lead with this number, else the newest lead of any kind
  if r.lead_id is null and length(right(r.phone, 10)) >= 6 then
    k := right(r.phone, 10);
    select id, data->>'name' into lid, nm from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
       and coalesce(data->>'closed','false') <> 'true' and coalesce(data->>'status','') not in ('Info','Cancelled')
     order by created_at desc limit 1;
    if lid is null then
      select id, data->>'name' into lid, nm from public.leads
       where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k order by created_at desc limit 1;
    end if;
    if lid is not null then update public.call_logs set lead_id = lid, client_name = coalesce(nm,'') where id = r.id; r.lead_id := lid; end if;
  end if;

  if ev = 'NOTIFY_ANSWER' then
    update public.call_logs set status = 'answered', answered_at = coalesce(answered_at, now()), extension = coalesce(ext, extension)
     where id = r.id and ended_at is null;
    return 'answered';
  elsif ev = 'NOTIFY_RECORD' then
    update public.call_logs set call_id_with_rec = coalesce(nullif(p->>'call_id_with_rec',''), call_id_with_rec) where id = r.id;
    return 'record';
  elsif ev in ('NOTIFY_END','NOTIFY_OUT_END') then
    disp := lower(coalesce(p->>'disposition',''));
    dur  := coalesce(nullif(regexp_replace(coalesce(p->>'duration',''), '\D', '', 'g'), '')::int, 0);
    st   := case when disp = 'answered' or (r.status = 'answered' and disp = '') then 'answered' else 'missed' end;
    update public.call_logs set status = st, disposition = nullif(disp,''), duration_sec = case when st = 'answered' then dur else 0 end,
           extension = coalesce(ext, extension), ended_at = now(),
           call_id_with_rec = case when coalesce(p->>'is_recorded','0') = '1' then coalesce(nullif(p->>'call_id_with_rec',''), call_id_with_rec) else call_id_with_rec end
     where id = r.id;
    -- NEW NUMBER: no lead has this phone -> create one (never a duplicate: the match above uses the last 10 digits)
    if r.lead_id is null and length(r.phone) >= 7 and length(r.phone) <= 15 then
      lid := gen_random_uuid();
      perform set_config('app.restoring', '1', true);
      insert into public.leads(id, data) values (lid, jsonb_build_object(
        'name', '+' || r.phone, 'phone', '+' || r.phone, 'status', 'New query', 'takenBy', 'Zadarma',
        'callLead', true, 'callLeadCid', cid, 'created', (extract(epoch from now()) * 1000)::bigint));
      perform set_config('app.restoring', '', true);
      update public.call_logs set lead_id = lid, client_name = '+' || r.phone where id = r.id;
      r.lead_id := lid; nl := true;
    end if;
    update public.call_logs set did = coalesce(nullif(p->>'called_did',''), did) where id = r.id;
    -- one clean line in the client's chat (once per call)
    if r.lead_id is not null and not exists (select 1 from public.lead_notes where wa_id = 'zd:' || cid) then
      shown := chr(128222) || ' Zadarma Call (' || case when st = 'answered' then 'Answered' when r.direction = 'outbound' then 'No answer' else 'Missed' end
               || ' - ' || dur || 's' || case when r.direction = 'outbound' then ', outgoing' else '' end || ')'
               || case when coalesce(ext, r.extension) is not null then ' handled by Ext ' || coalesce(ext, r.extension) else '' end;
      perform set_config('app.restoring', '1', true);      -- keeps the activity log free of one "note" line per call
      insert into public.lead_notes(lead_id, text, wa_id) values (r.lead_id, shown, 'zd:' || cid);
      perform set_config('app.restoring', '', true);
    end if;
    return 'ended:' || st || case when nl then ':new' else '' end;
  end if;
  return 'ok';
end $$;
revoke all on function public.zd_event(jsonb) from public, anon, authenticated;
grant execute on function public.zd_event(jsonb) to service_role;

-- PLAN: should the automatic WhatsApp template go to this client after this call?  (called by the webhook right after NOTIFY_END / NOTIFY_OUT_END)
-- Yes only when ALL are true: the client never wrote to us on WhatsApp, no template was sent before, and the call is incoming OR the lead was created by this very call.
-- It also marks the lead "pending" in one atomic step, so two events can never send two templates.
create or replace function public.zd_wa_plan(p_cid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.call_logs; k text; ok boolean; lid uuid;
begin
  select * into r from public.call_logs where pbx_call_id = p_cid;
  if not found or r.lead_id is null or length(r.phone) < 9 or length(r.phone) > 15 then return jsonb_build_object('send', false); end if;
  k := right(r.phone, 10);
  if exists (select 1 from public.wa_inbox where right(regexp_replace(coalesce(phone,''), '\D', '', 'g'), 10) = k) then
    update public.leads set data = data || '{"waTag":"active"}'::jsonb where id = r.lead_id and coalesce(data->>'waTag','') in ('','pending');
    return jsonb_build_object('send', false, 'why', 'already on WhatsApp');
  end if;
  ok := r.direction = 'inbound' or exists (select 1 from public.leads where id = r.lead_id and data->>'callLeadCid' = p_cid);
  if not ok then return jsonb_build_object('send', false, 'why', 'outgoing call to an existing contact'); end if;
  perform set_config('app.restoring', '1', true);
  update public.leads set data = data || jsonb_build_object('waTag', 'pending', 'waTplAt', (extract(epoch from now()) * 1000)::bigint)
   where id = r.lead_id and coalesce(data->>'waTag','') = '' returning id into lid;
  perform set_config('app.restoring', '', true);
  if lid is null then return jsonb_build_object('send', false, 'why', 'already handled'); end if;
  return jsonb_build_object('send', true, 'lead_id', r.lead_id, 'to', r.phone, 'name', r.client_name);
end $$;
revoke all on function public.zd_wa_plan(text) from public, anon, authenticated;
grant execute on function public.zd_wa_plan(text) to service_role;

-- RESULT of the template: p_state = pending (Meta accepted it, waiting for delivery) | none (number is not on WhatsApp) | retry (our fault, try again on the next call)
create or replace function public.zd_wa_result(p_cid text, p_wa_id text, p_state text, p_err text default null) returns void
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  select lead_id into lid from public.call_logs where pbx_call_id = p_cid;
  update public.call_logs set wa_msg_id = coalesce(nullif(p_wa_id,''), wa_msg_id), wa_error = nullif(left(coalesce(p_err,''), 300), '') where pbx_call_id = p_cid;
  if lid is null then return; end if;
  perform set_config('app.restoring', '1', true);
  if p_state = 'none' then update public.leads set data = data || '{"waTag":"none"}'::jsonb where id = lid;
  elsif p_state = 'retry' then update public.leads set data = data - 'waTag' - 'waTplAt' where id = lid and data->>'waTag' = 'pending';
  end if;
  perform set_config('app.restoring', '', true);
end $$;
revoke all on function public.zd_wa_result(text,text,text,text) from public, anon, authenticated;
grant execute on function public.zd_wa_result(text,text,text,text) to service_role;

-- DELIVERY REPORT from Meta for that template (called by the whatsapp-webhook function for every status):
--   delivered / read  -> "WhatsApp Active".   failed with 131026 (undeliverable = not on WhatsApp) -> "No WhatsApp (Call Only)".   Any other failure -> try again next call.
create or replace function public.zd_wa_status(p_wa_id text, p_status text, p_code text default null) returns void
language plpgsql security definer set search_path = public as $$
declare lid uuid; s text := lower(coalesce(p_status,''));
begin
  select lead_id into lid from public.call_logs where wa_msg_id = p_wa_id limit 1;
  if lid is null then return; end if;
  perform set_config('app.restoring', '1', true);
  if s in ('delivered','read') then update public.leads set data = data || '{"waTag":"active"}'::jsonb where id = lid;
  elsif s = 'failed' then
    if coalesce(p_code,'') = '131026' then update public.leads set data = data || '{"waTag":"none"}'::jsonb where id = lid;
    else update public.leads set data = data - 'waTag' - 'waTplAt' where id = lid and data->>'waTag' = 'pending'; end if;
    update public.call_logs set wa_error = 'WhatsApp status failed, code ' || coalesce(p_code,'?') where wa_msg_id = p_wa_id;
  end if;
  perform set_config('app.restoring', '', true);
end $$;
revoke all on function public.zd_wa_status(text,text,text) from public, anon, authenticated;
grant execute on function public.zd_wa_status(text,text,text) to service_role;

-- AI SUMMARY: saved on the call and added under the call line in the client's chat
create or replace function public.zd_summary(p_cid text, p_text text, p_url text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.call_logs set summary = left(p_text, 600) where pbx_call_id = p_cid and summary is null;
  if not found then return; end if;
  perform set_config('app.restoring', '1', true);
  update public.lead_notes set text = text || E'\n' || chr(128221) || ' ' || left(p_text, 600) || case when coalesce(p_url,'') <> '' then E'\n' || chr(127911) || ' ' || p_url else '' end
   where wa_id = 'zd:' || p_cid and text not like '%' || chr(128221) || '%';
  perform set_config('app.restoring', '', true);
end $$;
revoke all on function public.zd_summary(text,text,text) from public, anon, authenticated;
grant execute on function public.zd_summary(text,text,text) to service_role;

-- the recording link is added to the call line when it arrives (even without AI)
create or replace function public.zd_record(p_cid text, p_url text, p_until timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.call_logs set recording_url = p_url, recording_until = p_until where pbx_call_id = p_cid or call_id_with_rec = p_cid;
  perform set_config('app.restoring', '1', true);
  update public.lead_notes set text = text || E'\n' || chr(127911) || ' ' || p_url
   where wa_id = 'zd:' || p_cid and text not like '%' || chr(127911) || '%' and coalesce(p_url,'') <> '';
  perform set_config('app.restoring', '', true);
end $$;
revoke all on function public.zd_record(text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.zd_record(text,text,timestamptz) to service_role;

-- ======================================== 25 realtime-fix.sql ========================================
-- Turns on live updates for all CRM tables. Safe to run again.
do $$
declare t text;
begin
  foreach t in array array['leads','lead_notes','lead_finance','profiles','notifications','recycle_bin'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;   -- already on
              when undefined_table then null;    -- table not created yet
    end;
  end loop;
end $$;

select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;
