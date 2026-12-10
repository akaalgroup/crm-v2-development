-- AKAAL CRM: passenger document data (passport OCR) + 6-month expiry warning. Safe to run again.
-- Run together with autostage-setup.sql (any order).
-- NOTE: this table holds passport numbers and dates of birth = sensitive personal data (GDPR). Only logged-in, active staff can read it.
--       Delete a passenger's data (button "Delete" in the CRM) once the booking is finished and you no longer need it.

create or replace function public.safe_date(t text) returns date
language plpgsql immutable as $$
begin
  if t ~ '^\d{4}-\d{2}-\d{2}$' then return t::date; end if;
  return null;
exception when others then return null;
end $$;

create table if not exists public.lead_documents (
  id                      uuid primary key default gen_random_uuid(),
  lead_id                 uuid not null references public.leads(id) on delete cascade,
  passenger_full_name     text,
  surname                 text,
  given_names             text,
  passport_number         text,
  date_of_birth           date,
  passport_expiry         date,
  document_type           text,
  passport_expiry_warning boolean not null default false,
  source_wa_id            text,
  source_path             text,
  extracted_by            text,                 -- 'ai' (read automatically), 'ai-manual' (button), 'manual' (typed by staff)
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index if not exists lead_documents_lead_idx on public.lead_documents (lead_id);
create index if not exists lead_documents_exp_idx  on public.lead_documents (passport_expiry);

-- the warning flag: passport expires within 6 months from today (or is already expired)
create or replace function public.lead_documents_flag() returns trigger
language plpgsql as $$
begin
  new.passport_expiry_warning := new.passport_expiry is not null and new.passport_expiry < (current_date + interval '6 months')::date;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists lead_documents_flag on public.lead_documents;
create trigger lead_documents_flag before insert or update on public.lead_documents
  for each row execute function public.lead_documents_flag();

alter table public.lead_documents enable row level security;
drop policy if exists "docs read"   on public.lead_documents;
drop policy if exists "docs insert" on public.lead_documents;
drop policy if exists "docs update" on public.lead_documents;
drop policy if exists "docs delete" on public.lead_documents;
create policy "docs read"   on public.lead_documents for select to authenticated using (public.is_active());
create policy "docs insert" on public.lead_documents for insert to authenticated with check (public.is_active());
create policy "docs update" on public.lead_documents for update to authenticated using (public.is_active()) with check (public.is_active());
create policy "docs delete" on public.lead_documents for delete to authenticated using (public.is_active());
grant select, insert, update, delete on public.lead_documents to authenticated;
grant all on public.lead_documents to service_role;

do $$ begin
  alter publication supabase_realtime add table public.lead_documents;
exception when others then null;   -- already added
end $$;

-- save what the AI read (used by the webhook and by the crm-tools function). Same photo + same name = the row is updated, not duplicated.
create or replace function public.doc_save(p_lead uuid, p_wa text, p_path text, p_p jsonb, p_by text default 'ai') returns uuid
language plpgsql security definer set search_path = public as $$
declare gv text; sv text; fn text; num text; dob date; ex date; dt text; rid uuid;
begin
  gv := nullif(trim(coalesce(p_p->>'given_names','')), ''); sv := nullif(trim(coalesce(p_p->>'surname','')), '');
  fn := nullif(trim(coalesce(nullif(p_p->>'full_name',''), concat_ws(' ', gv, sv))), '');
  num := nullif(upper(regexp_replace(coalesce(p_p->>'doc_number',''), '[^A-Za-z0-9]', '', 'g')), '');
  dob := public.safe_date(p_p->>'dob'); ex := public.safe_date(p_p->>'expiry');
  dt := case lower(coalesce(p_p->>'doc_type',''))
          when 'passport' then 'Passport' when 'id_card' then 'ID card' when 'residence_permit' then 'Residence permit' when 'visa' then 'Visa' else 'Identity document' end;
  if fn is null and num is null and ex is null and dob is null then return null; end if;
  select id into rid from public.lead_documents
   where lead_id = p_lead and coalesce(source_path,'') = coalesce(p_path,'') and coalesce(passenger_full_name,'') = coalesce(fn,'') limit 1;
  if rid is null then
    insert into public.lead_documents(lead_id, passenger_full_name, surname, given_names, passport_number, date_of_birth, passport_expiry, document_type, source_wa_id, source_path, extracted_by)
    values (p_lead, fn, sv, gv, num, dob, ex, dt, p_wa, p_path, p_by) returning id into rid;
  else
    update public.lead_documents set surname = sv, given_names = gv, passport_number = num, date_of_birth = dob, passport_expiry = ex, document_type = dt, extracted_by = p_by where id = rid;
  end if;
  return rid;
end $$;
revoke all on function public.doc_save(uuid,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.doc_save(uuid,text,text,jsonb,text) to service_role;

-- keep the flag right as time passes (called every hour by followup_run if you use the follow-up job; also safe to run by hand)
create or replace function public.docs_refresh_warnings() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.lead_documents set passport_expiry_warning = (passport_expiry is not null and passport_expiry < (current_date + interval '6 months')::date)
   where passport_expiry_warning is distinct from (passport_expiry is not null and passport_expiry < (current_date + interval '6 months')::date);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.docs_refresh_warnings() from public, anon, authenticated;
grant execute on function public.docs_refresh_warnings() to service_role;
