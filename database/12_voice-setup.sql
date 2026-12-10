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
