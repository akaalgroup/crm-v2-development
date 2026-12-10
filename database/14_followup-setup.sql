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
