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
