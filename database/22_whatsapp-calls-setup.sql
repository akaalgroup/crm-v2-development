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
