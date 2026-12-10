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
