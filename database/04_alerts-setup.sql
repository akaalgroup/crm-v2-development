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
