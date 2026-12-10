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
