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
