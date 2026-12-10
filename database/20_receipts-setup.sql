-- PAYMENT RECEIPTS module. Run once in Supabase -> SQL Editor (after autostage-setup.sql and register-setup.sql).
-- Needs the existing functions public.is_active() and public.is_admin(), and the tables wa_inbox, leads, crm_settings.

create table if not exists public.payment_receipts (
  id               uuid primary key default gen_random_uuid(),
  wa_id            text unique,                         -- WhatsApp message id: one receipt per message, never twice
  lead_id          uuid references public.leads(id) on delete set null,
  client_phone     text not null default '',
  client_name      text not null default '',
  bank             text not null default 'Other',          -- folder: BPER | UniCredit | Western Union | MoneyGram | Other
  bank_manual      boolean not null default false,       -- staff corrected the bank by hand: automatic re-check leaves it alone
  amount           numeric(12,2),
  currency         text not null default 'EUR',
  receipt_date     date,                                 -- date printed on the receipt (or the day it arrived if not readable)
  received_at      timestamptz not null default now(),   -- when the client sent it
  received_day     date not null default ((now() at time zone 'Europe/Rome')::date),   -- the daily folder (Italy time)
  file_path        text,                                 -- Storage bucket "screenshots", e.g. wa/in/wamid.xxx.jpg
  mime_type        text,
  file_name        text,
  payer_name       text,
  beneficiary_name text,
  beneficiary_iban text,
  beneficiary_bank text,                                 -- name of the receiver's bank as printed (e.g. UNICREDIT SPA)
  provider         text,                                 -- payment system printed on the proof (Western Union, MoneyGram, Postepay, PayPal ...), null for a normal bank transfer
  reference        text,
  confidence       text,
  possible_dup     boolean not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists pr_day_bank_idx   on public.payment_receipts (received_day, bank);
create index if not exists pr_rdate_bank_idx on public.payment_receipts (receipt_date, bank);
create index if not exists pr_lead_idx       on public.payment_receipts (lead_id);
create index if not exists pr_phone_idx      on public.payment_receipts (client_phone);
create index if not exists pr_ref_idx        on public.payment_receipts (reference) where reference is not null;

alter table public.payment_receipts add column if not exists beneficiary_bank text;
alter table public.payment_receipts add column if not exists provider text;
-- manual check: the AI flags a receipt it is not sure about; staff look at the file and press "Verified"
alter table public.payment_receipts add column if not exists needs_review boolean not null default false;
alter table public.payment_receipts add column if not exists review_reason text;
alter table public.payment_receipts add column if not exists verified boolean not null default false;
alter table public.payment_receipts add column if not exists verified_by text;
alter table public.payment_receipts add column if not exists verified_at timestamptz;
create index if not exists pr_review_idx on public.payment_receipts (received_at) where needs_review and not verified;
alter table public.payment_receipts drop constraint if exists payment_receipts_bank_check;
alter table public.payment_receipts add constraint payment_receipts_bank_check check (bank in ('BPER','UniCredit','Western Union','MoneyGram','Other'));

-- access rights (RLS below decides which rows)
grant select, update, delete on public.payment_receipts to authenticated;
revoke all on public.payment_receipts from anon;
grant all on public.payment_receipts to service_role;
alter table public.payment_receipts enable row level security;
drop policy if exists "pr read"   on public.payment_receipts;
drop policy if exists "pr update" on public.payment_receipts;
drop policy if exists "pr delete" on public.payment_receipts;
create policy "pr read"   on public.payment_receipts for select to authenticated using (public.is_active());
create policy "pr update" on public.payment_receipts for update to authenticated using (public.is_active()) with check (public.is_active());   -- fix bank / amount by hand
create policy "pr delete" on public.payment_receipts for delete to authenticated using (public.is_admin());
-- no INSERT policy for staff: rows are created only by the webhook (service role) through pr_record()

-- live updates in the CRM
alter table public.payment_receipts replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='payment_receipts') then
    alter publication supabase_realtime add table public.payment_receipts;
  end if;
end $$;

-- ===== our two bank accounts (set by an admin in the CRM: Receipts -> Bank settings) =====
-- pr_bper_iban / pr_uni_iban : last 4-6 characters of OUR IBAN (e.g. 1234 or 4A1234); several accounts: separate with ;
-- pr_bper_name / pr_uni_name : name(s) of the account holder as printed on transfers; several names separated by ;
insert into public.crm_settings(key,value) values ('pr_bper_iban',''),('pr_bper_name',''),('pr_uni_iban',''),('pr_uni_name','') on conflict (key) do nothing;

-- starting values taken from your real receipts (only filled where still empty; change them any time in the CRM: Receipts -> Bank settings)
update public.crm_settings set value = 'AK GROUP SRL'     where key = 'pr_bper_name' and value = '';
update public.crm_settings set value = '920624'           where key = 'pr_bper_iban' and value = '';
update public.crm_settings set value = 'AKAAL GROUP SNC'  where key = 'pr_uni_name'  and value = '';
update public.crm_settings set value = '7312337'          where key = 'pr_uni_iban'  and value = '';

create or replace function public.pr_settings_get() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_object_agg(key, value) from public.crm_settings where key like 'pr\_%'), '{}'::jsonb);
end $$;
create or replace function public.pr_settings_set(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  foreach k in array array['pr_bper_iban','pr_bper_name','pr_uni_iban','pr_uni_name'] loop
    if p ? k then insert into public.crm_settings(key,value) values (k, left(trim(coalesce(p->>k,'')), 200)) on conflict (key) do update set value = excluded.value; end if;
  end loop;
end $$;
revoke all on function public.pr_settings_get() from public, anon;  grant execute on function public.pr_settings_get() to authenticated;
revoke all on function public.pr_settings_set(jsonb) from public, anon; grant execute on function public.pr_settings_set(jsonb) to authenticated;

-- ===== helpers =====
create or replace function public.pr_norm(t text) returns text language sql immutable as $$ select regexp_replace(lower(coalesce(t,'')), '[^a-z0-9]', '', 'g') $$;

-- which of OUR banks received the money?   (a transfer to somebody else's account at the same bank must NOT land in our folders)
--  1) the end of OUR IBAN as typed in Bank settings (several endings can be separated by ; or ,)
--  2) the receiver's bank says UniCredit / BPER (printed bank name, BIC or the bank code inside the IBAN: UniCredit 02008, BPER 05387)
--     AND the account holder is us: name contains "akaal" or one of the holder names from Bank settings
--  3) only the holder name: used only when it points to exactly one of the two banks
-- everything else = Other (staff can move it with the Bank dropdown)
drop function if exists public.pr_bank(text, text);
drop function if exists public.pr_bank(text, text, text);
drop function if exists public.pr_bank(text, text, text, text);
create or replace function public.pr_bank(p_iban text, p_name text, p_bank text default null, p_provider text default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare iban text := upper(regexp_replace(coalesce(p_iban,''), '[^A-Za-z0-9]', '', 'g')); nm text := public.pr_norm(p_name); bk text := public.pr_norm(p_bank); pv text := public.pr_norm(p_provider);
        bi text := coalesce((select value from public.crm_settings where key='pr_bper_iban'),'');
        ui text := coalesce((select value from public.crm_settings where key='pr_uni_iban'),'');
        bn text := coalesce((select value from public.crm_settings where key='pr_bper_name'),'');
        un text := coalesce((select value from public.crm_settings where key='pr_uni_name'),'');
        x text; own boolean := false; nb boolean := false; nu boolean := false;
begin
  -- money-transfer services get their own folder
  if pv like '%westernunion%' or pv = 'wu' then return 'Western Union'; end if;
  if pv like '%moneygram%' then return 'MoneyGram'; end if;
  if iban <> '' then
    for x in select upper(regexp_replace(s, '[^A-Za-z0-9]', '', 'g')) from unnest(regexp_split_to_array(bi, '[;,]')) s loop if length(x) >= 3 and right(iban, length(x)) = x then return 'BPER'; end if; end loop;
    for x in select upper(regexp_replace(s, '[^A-Za-z0-9]', '', 'g')) from unnest(regexp_split_to_array(ui, '[;,]')) s loop if length(x) >= 3 and right(iban, length(x)) = x then return 'UniCredit'; end if; end loop;
  end if;
  if nm <> '' then
    for x in select public.pr_norm(s) from unnest(string_to_array(bn, ';')) s loop if length(x) >= 4 and (nm like '%' || x || '%' or x like '%' || nm || '%') then nb := true; end if; end loop;
    for x in select public.pr_norm(s) from unnest(string_to_array(un, ';')) s loop if length(x) >= 4 and (nm like '%' || x || '%' or x like '%' || nm || '%') then nu := true; end if; end loop;
    own := nm like '%akaal%' or nm like '%akgroup%' or nb or nu;
  end if;
  if own then
    if bk like '%unicredit%' or bk like '%uncritm%' or iban ~ '^IT[0-9]{2}[A-Z]02008' then return 'UniCredit'; end if;
    if bk like '%bper%' or bk like '%bpmoit%' or iban ~ '^IT[0-9]{2}[A-Z]05387' then return 'BPER'; end if;
    if nb and not nu then return 'BPER'; end if;
    if nu and not nb then return 'UniCredit'; end if;
  end if;
  return 'Other';
end $$;

-- "1.234,56"  "1,234.56"  "450,00"  "450.00"  "EUR 450"  "1.250"  -> numeric
create or replace function public.pr_num(t text) returns numeric language plpgsql immutable as $$
declare s text := regexp_replace(coalesce(t,''), '[^0-9.,]', '', 'g'); lc int; ld int;
begin
  if s = '' then return null; end if;
  lc := length(s) - length(replace(s, ',', '')); ld := length(s) - length(replace(s, '.', ''));
  if lc > 0 and ld > 0 then
    if strpos(reverse(s), ',') < strpos(reverse(s), '.') then s := replace(replace(s, '.', ''), ',', '.');   -- 1.234,56
    else s := replace(s, ',', ''); end if;                                                                       -- 1,234.56
  elsif lc > 0 then
    if lc = 1 and s ~ ',[0-9]{1,2}$' then s := replace(s, ',', '.'); else s := replace(s, ',', ''); end if;
  elsif ld > 0 then
    if ld > 1 or s ~ '^[0-9]{1,3}\.[0-9]{3}$' then s := replace(s, '.', ''); end if;                              -- 1.250 = 1250
  end if;
  begin return round(s::numeric, 2); exception when others then return null; end;
end $$;

create or replace function public.pr_date(t text) returns date language plpgsql immutable as $$
declare s text := trim(coalesce(t,'')); m text[];
begin
  m := regexp_match(s, '(20[0-9]{2})-([0-9]{1,2})-([0-9]{1,2})');
  if m is not null then begin return make_date(m[1]::int, m[2]::int, m[3]::int); exception when others then null; end; end if;
  m := regexp_match(s, '([0-9]{1,2})[/.\-]([0-9]{1,2})[/.\-](20[0-9]{2}|[0-9]{2})\y');
  if m is not null then begin return make_date(case when length(m[3]) = 2 then 2000 + m[3]::int else m[3]::int end, m[2]::int, m[1]::int); exception when others then null; end; end if;
  -- "lunedì 07 dicembre 2026", "7 Dec 2026", "07 gen. 2027"
  m := regexp_match(lower(s), '([0-9]{1,2})\s+([a-zà-ú]{3,})\.?\s+(20[0-9]{2})');
  if m is not null then
    declare mon int := (jsonb_build_object('gen',1,'jan',1,'feb',2,'mar',3,'apr',4,'mag',5,'may',5,'giu',6,'jun',6,'lug',7,'jul',7,'ago',8,'aug',8,'set',9,'sep',9,'ott',10,'oct',10,'nov',11,'dic',12,'dec',12)->>left(m[2],3))::int;
    begin
      if mon is not null then return make_date(m[3]::int, mon, m[1]::int); end if;
    exception when others then null; end;
  end if;
  return null;
end $$;

-- ===== called by the webhook after the AI read the file =====
create or replace function public.pr_record(p_wa_id text, p_res jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare w record; ld jsonb; kind text := lower(coalesce(p_res->>'kind','')); conf text := lower(coalesce(p_res->>'confidence','low'));
        amt numeric; cur text; rd date; ben_i text; ben_n text; ref text; bk text; dup boolean := false; rid uuid; rday date; why text[] := '{}'; leg text := lower(coalesce(p_res->>'legibility',''));
begin
  if kind <> 'payment' then return 'not a receipt'; end if;   -- a payment the AI is unsure about is still saved, but flagged for manual check
  select * into w from public.wa_inbox where wa_id = p_wa_id and direction = 'in';
  if not found then return 'no message'; end if;
  if exists (select 1 from public.payment_receipts where wa_id = p_wa_id) then return 'duplicate'; end if;
  if coalesce(w.storage_path,'') = '' then return 'no file'; end if;
  select data into ld from public.leads where id = w.lead_id;
  amt := public.pr_num(p_res->>'amount');
  cur := coalesce(nullif(upper(left(regexp_replace(coalesce(p_res->>'currency',''), '[^A-Za-z]', '', 'g'), 3)), ''), 'EUR');
  rday := (w.at at time zone 'Europe/Rome')::date;
  rd := coalesce(public.pr_date(p_res->>'date'), rday);
  if rd > rday + 1 or rd < rday - 400 then rd := rday; end if;      -- unreadable / absurd date: use the day it arrived
  ben_i := nullif(upper(regexp_replace(coalesce(p_res->>'beneficiary_iban',''), '[^A-Za-z0-9]', '', 'g')), '');
  ben_n := nullif(left(trim(coalesce(p_res->>'beneficiary_name','')), 120), '');
  ref := nullif(left(trim(coalesce(p_res->>'reference','')), 60), '');
  bk := public.pr_bank(ben_i, ben_n, p_res->>'beneficiary_bank', p_res->>'provider');
  if ref is not null and exists (select 1 from public.payment_receipts where reference = ref and amount is not distinct from amt) then dup := true; end if;
  -- when must a person check it?  (any reason below = "Needs check", and it stays out of the bank totals until verified)
  if amt is null then why := array_append(why, ('amount not readable')::text); elsif amt <= 0 then why := array_append(why, ('amount is zero')::text); elsif amt >= 3000 then why := array_append(why, ('big amount, check it')::text); end if;
  if conf <> 'high' then why := array_append(why, (('AI confidence: ' || conf))::text); end if;
  if leg in ('partly','poor') then why := array_append(why, (('receipt is ' || case when leg = 'poor' then 'hard to read' else 'only partly readable' end))::text); end if;
  if bk = 'Other' and ben_i is null and ben_n is null then why := array_append(why, ('receiver not found')::text); end if;
  if p_res->>'date' is null or public.pr_date(p_res->>'date') is null then why := array_append(why, ('date not readable')::text); end if;
  if dup then why := array_append(why, ('possible duplicate')::text); end if;
  insert into public.payment_receipts(wa_id, lead_id, client_phone, client_name, bank, amount, currency, receipt_date, received_at, received_day, file_path, mime_type, file_name,
                                      payer_name, beneficiary_name, beneficiary_iban, beneficiary_bank, provider, reference, confidence, possible_dup, needs_review, review_reason)
  values (p_wa_id, w.lead_id, coalesce(w.phone,''), coalesce(nullif(ld->>'name',''), nullif(p_res->>'payer_name',''), ''), bk, amt, cur, rd, w.at, rday, w.storage_path, w.mime_type, w.file_name,
          nullif(left(trim(coalesce(p_res->>'payer_name','')), 120), ''), ben_n, ben_i, nullif(left(trim(coalesce(p_res->>'beneficiary_bank','')), 80), ''), nullif(left(trim(coalesce(p_res->>'provider','')), 60), ''), ref, conf, dup, coalesce(array_length(why,1),0) > 0, nullif(array_to_string(why, '; '), ''))
  returning id into rid;
  return 'saved:' || bk;
end $$;
revoke all on function public.pr_record(text,jsonb) from public, anon, authenticated;
grant execute on function public.pr_record(text,jsonb) to service_role;

-- admin: after typing / changing the bank details, re-sort all receipts that were NOT corrected by hand
create or replace function public.pr_reclassify() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.payment_receipts set bank = public.pr_bank(beneficiary_iban, beneficiary_name, beneficiary_bank, provider) where not bank_manual and bank is distinct from public.pr_bank(beneficiary_iban, beneficiary_name, beneficiary_bank, provider);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.pr_reclassify() from public, anon; grant execute on function public.pr_reclassify() to authenticated;

-- one-time: old receipts that have no readable amount or low confidence also go to the "Needs check" list (safe to run again)
update public.payment_receipts set needs_review = true,
       review_reason = coalesce(review_reason, case when amount is null then 'amount not readable' else 'AI confidence: low' end)
 where not needs_review and not verified and (amount is null or amount <= 0 or lower(coalesce(confidence,'')) = 'low');
