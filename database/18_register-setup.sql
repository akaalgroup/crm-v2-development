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
