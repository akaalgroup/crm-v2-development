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
