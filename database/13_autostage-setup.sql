-- AKAAL GROUP: automatic stage sorting of WhatsApp chats. Run in Supabase -> SQL Editor AFTER whatsapp-setup.sql. Safe to re-run.
-- Stages used:  Follow-up = "Quote Sent" | Ticket Issue = "Ready to Issue" (staff still has to create the PNR)
--               Payment Receipt = NO stage change, orange tag "Payment Verification Needed" (staff checks the bank, then moves it by hand)
--               Flight Change = "Date Change" | New Inquiry = "New query" (stays) | Needs Review = stage not changed, orange tag

-- ===== Media columns (photos / PDFs): the message record keeps type, storage path, mime type, file name and caption =====
alter table public.wa_inbox   add column if not exists message_type text not null default 'text';
alter table public.wa_inbox   add column if not exists storage_path  text;
alter table public.wa_inbox   add column if not exists mime_type     text;
alter table public.wa_inbox   add column if not exists file_name     text;
alter table public.wa_inbox   add column if not exists caption       text;
alter table public.lead_notes add column if not exists media_type    text;   -- 'image' | 'document'
alter table public.lead_notes add column if not exists mime_type     text;
alter table public.lead_notes add column if not exists file_name     text;
alter table public.lead_notes add column if not exists wa_id         text;
alter table public.lead_notes add column if not exists recv_at       timestamptz;   -- when the webhook received the message (speed measuring)
alter table public.lead_notes add column if not exists prov_at       timestamptz;   -- the time WhatsApp says the message was sent

create or replace function public.wa_rank(p_stage text) returns int
language sql immutable as $$
  select case coalesce(p_stage,'')
    when 'New query' then 0 when 'Missed Call' then 0
    when 'Quote Sent' then 1 when 'Follow-up' then 1 when 'Waiting client' then 1 when 'Date Change' then 1
    when 'Ready to Issue' then 2 when 'Document Received' then 2
    when 'PNR created' then 3 when 'PNR Hold' then 3 when 'VOID / issue' then 3 when 'Payment to confirm' then 3
    when 'Issued' then 4 when 'Ticket Issued' then 4
    when 'Payment received' then 5
    else 9 end $$;

-- ===== 0) Who gets a NEW lead? =====
-- 'first_quote' (default): the lead stays unassigned until a staff member sends the first quote from the CRM; that person keeps it.
-- 'round_robin': a brand-new lead is given at once to the next staff member (online people first, then who got a lead longest ago).
-- Switch any time with:  update public.crm_settings set value='round_robin' where key='new_lead_assign';
create table if not exists public.crm_settings (key text primary key, value text not null);
alter table public.crm_settings enable row level security;
revoke all on public.crm_settings from anon, authenticated;
insert into public.crm_settings(key,value) values ('new_lead_assign','first_quote') on conflict (key) do nothing;

create or replace function public.wa_pick_staff() returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid; q text;
begin
  q := 'select p.id from public.profiles p where p.active and coalesce(p.role,''staff'') <> ''admin'' order by ' ||
       case when to_regclass('public.presence') is not null
            then '(case when exists(select 1 from public.presence x where x.user_id = p.id and x.last_seen > now() - interval ''150 seconds'') then 0 else 1 end), ' else '' end ||
       '(select max(l.created_at) from public.leads l where l.data->>''assigneeId'' = p.id::text) asc nulls first limit 1';
  execute q into r;
  if r is null then select p.id into r from public.profiles p where p.active order by random() limit 1; end if;
  return r;
end $$;
revoke all on function public.wa_pick_staff() from public, anon, authenticated;
grant execute on function public.wa_pick_staff() to service_role;

-- ===== 0b) What kind of file is it? (file name / caption markers, so a ticket PDF is NOT taken for a quote) =====
create or replace function public.wa_docmark(p_name text, p_mime text, p_text text) returns text
language sql immutable as $$
  select case when coalesce(p_name,'') ~* '\.pdf$' or coalesce(p_mime,'') ~* 'pdf' then
           ' pdfdoc'
           || case when lower(coalesce(p_name,'') || ' ' || coalesce(p_text,'')) ~ '(ticket|tkt|e-ticket|biglietto|itinerary|pnr|boarding|issued|emess)' or coalesce(p_name,'') || ' ' || coalesce(p_text,'') ~ '(ਟਿਕਟ|टिकट|टिकिट)' then ' ticketdoc' else '' end
           || case when lower(coalesce(p_name,'') || ' ' || coalesce(p_text,'')) ~ '(quot|preventivo|offer|proforma|estimate|fare|price|rate)' then ' quotedoc' else '' end
         else '' end $$;

-- ===== 1) RULES (pure function: text in, category out). Works for English, Hindi and Punjabi (Roman + Devanagari + Gurmukhi) =====
create or replace function public.wa_classify(p_stage text, p_dir text, p_kind text, p_text text)
returns table(cat text, target text, rule text, conf text, reason text)
language plpgsql immutable as $$
declare
  t text := lower(coalesce(p_text,''));
  rk int := public.wa_rank(p_stage);
  hasdoc boolean := coalesce(p_kind,'') in ('image','document','sticker');
  booked boolean := coalesce(p_stage,'') in ('PNR created','PNR Hold','Issued','Ticket Issued','Payment received','Date Change');
  pay_w boolean; pay_d boolean; neg boolean; fc boolean; acc boolean; accneg boolean; ack boolean; price boolean; acc2 boolean; weak boolean;
begin
  if t like '[% received - open whatsapp%' or t like '[photo]%' or t like '[pdf]%' then t := regexp_replace(t, '^\[[^\]]*\]\s*(received - open whatsapp to see it)?', ''); end if;
  t := btrim(t);
  if rk = 9 then return; end if;                       -- Info / Cancelled / unknown stage: never touch
  if coalesce(p_kind,'') = 'reaction' then return; end if;   -- an emoji reaction (thumbs-up, folded hands ...) never moves a stage

  pay_w := t ~ '\y(payment|paymnt|pymt|paid|pay|paise|paisa|pese|bonifico|transfer|transferred|receipt|ricevuta|screenshot|ss|utr|txn|transaction|slip|upi|gpay|paytm|phonepe|neft|imps|rtgs|wire|deposit|deposited)\y' or t ~ 'पेमेंट|भुगतान|पैसे|पैसा|रसीद|ਪੇਮੈਂਟ|ਪੈਸੇ|ਪੈਸਾ|ਰਸੀਦ';
  pay_d := t ~ '\y(done|completed|complete|sent|made|kar diya|kar di|kr diya|kr di|kar ditta|kar ditti|kita|kitta|kitti|kar dita|ho gya|ho gaya|ho gyi|ho gayi|hogya|hogaya|bhej diya|bhej di|bhej ditta|bhej ditti|bheja|fatto|effettuato|inviato|paid|deposited|attached)\y' or t ~ 'कर दिया|कर दी|कर दिए|हो गया|हो गई|भेज दिया|भेज दी|ਕਰ ਦਿੱਤਾ|ਕਰ ਦਿੱਤੀ|ਕਰਤਾ|ਹੋ ਗਿਆ|ਹੋ ਗਈ|ਭੇਜ ਦਿੱਤਾ|ਭੇਜ ਦਿੱਤੀ|ਕੀਤਾ|ਕੀਤੀ';
  neg   := t ~ '\y(not|nahi|nhi|nai|no|kal|later|baad|tomorrow|karunga|karungi|karenge|karna|karni|krna|krni|krunga|karwana|will|wait|when|kab|kida|kive|kaise|kese|how|link|account|iban|details|detail)\y' or t ~ 'नहीं|कल|बाद|करूंगा|करूँगा|करेंगे|कब|कैसे|ਨਹੀਂ|ਕੱਲ|ਬਾਅਦ|ਕਰਾਂਗਾ|ਕਰਾਂਗੇ|ਕਦੋਂ|ਕਿਵੇਂ';
  fc    := t ~ '\y(re-?schedul\w*|postpon\w*|prepon\w*|cancel\w*|refund\w*|name (change|correction|correct|spelling)|(change|changing|modify|correct)\w* (the |my |our |of )?(date|dates|flight|time|name|ticket|journey|travel|booking)|(date|flight|time|name|ticket|booking) (change|changes|badal\w*|tabdeel\w*|correction)|badal\w*|tabdeel\w*|badlo|badlna|rimborso|cambio (data|volo|nome)|cambiare|annull\w*|extend|extension)\y' or t ~ 'बदल|रद्द|कैंसल|रिफंड|रीशेड्यूल|ਬਦਲ|ਰੱਦ|ਕੈਂਸਲ|ਰਿਫੰਡ|ਤਬਦੀਲ';
  acc   := t ~ '\y(confirm\w*|book (it|kar|kr|karo|kro|do|krdo|kardo|now)|book kar\w*|issue (it|the ticket|kar|kr|karo|do)|(ticket|tickets|tkt) (kar|kr|bana|bna|chahida|chahiye|chaida|karo|do|de do|book|issue|karna|karni)|go ahead|proceed|lock (it|kar)|finali[sz]e\w*|ok book|okay book|lets go|let''s go|chalo book|confermo|conferma|procedi|emetti|prenota\w*)\y' or t ~ 'कन्फर्म|बुक कर|टिकट (कर|बना|चाहिए)|फाइनल|ਕਨਫਰਮ|ਬੁੱਕ ਕਰ|ਟਿਕਟ (ਕਰ|ਬਣਾ|ਚਾਹੀਦੀ|ਬੁੱਕ)|ਫਾਈਨਲ';
  accneg:= t ~ '\y(not|nahi|nhi|nai|don''?t|dont|later|baad|think|soch\w*|dekh\w*|puch\w*|pucho|ask|discuss|wait|ruk\w*|if|agar|kya|kal|tomorrow|parso|parsu)\y' or t ~ 'नहीं|सोच|पूछ|रुक|ਨਹੀਂ|ਸੋਚ|ਪੁੱਛ';
  -- Punjabi / Hindi "do it" phrases after a quote: "krva rhea", "karwa do", "kar deo", "eh wali final kar do", "ok kar do"
  acc2  := (t ~ '\y(krva|karva|karwa|kerva|krwa|karwao|karao|krao|karvao|kravo)\y'
            or t ~ '\y(kar|kr|karo|kro|kra) (deo|do|dio|diyo|dyo|dijiye|dijyo|den|dena)\y'
            or t ~ '\y(ok|okay|okk) (kar|kr|karo|kro)\y'
            or t ~ '\y(eh|ehh|ih|ye|yeh|is|iss)\s*(wali|vali|wala|vala)\y.*\y(kar|kr|karo|kro|final)\y'
            or t ~ '\yfinal (kar|kr|karo|kro)\y'
            or t ~ '\y(booking|bookin|bukking|bookng|ticket|tkt) ?(kardo|krdo|kar do|kr do|karo|kro|kar deo|kr deo|kardyo|kardiyo)\y'
            or t ~ '\y(kardo|krdo|kardyo|kardiyo|kardena)\y')
           and not (t ~ '\y(kam|less|discount|sasta|saste|sasti|cheap\w*|reduce|ghat\w*|thoda|thora|price|rate|rates|fare|paise|paisa|pese|rupe\w*|euro|payment|paymnt|bonifico|receipt|account|iban|link|photo|pic|msg|message|call|reply|jawab|date|change|cancel\w*|refund\w*)\y' or t ~ '[0-9]{3,}');
  -- very short "done hai" / "bhej do": only counted while the stage is exactly Quote Sent
  weak  := coalesce(p_stage,'') in ('Quote Sent','Follow-up') and t ~ '^[[:space:].!]*((ok|ji|han|haan|hanji|haanji) )?(done( hai| ji| hai ji)?|bhej (do|deo|dio|dyo)|bhejo)[[:space:].!]*$';
  acc   := acc or acc2 or weak;
  ack   := t ~ '^[[:space:].!]*(ok|okay|okk|k|ok ji|thik hai|theek hai|thik|theek|haan|han|ha|haan ji|han ji|ji|ji ji|accha|achha|hmm|hm|yes|yep|sure|alright|fine|bilkul|sahi|ठीक है|ठीक|हाँ|हां|जी|ਠੀਕ ਹੈ|ਠੀਕ|ਹਾਂ ਜੀ|ਹਾਂਜੀ|ਜੀ)( ji| jee| g| ਜੀ)?[[:space:].!]*$';
  price := t ~ '[0-9]{2,}' and (t ~ '\y(fare|fares|price|prices|rate|rates|total|cost|quote|quotation|offer|only|per person|pp|each|eur|euro|euros|inr|rs|usd|aed|kiraya|kiraaya|tariffa|prezzo|costo|totale)\y' or t ~ '[€₹$£]|किराया|ਕਿਰਾਇਆ|रुपये|ਰੁਪਏ|यूरो|ਯੂਰੋ');

  ---------- outgoing (staff -> client) ----------
  if p_dir = 'out' then
    -- staff sent the booking code: "PNR:- PF5MNE" / "Record Locator: 3M8BTY" or Amadeus itinerary lines like "25DEC MXPHEL HK1 10:55"
    if rk <= 2 and (coalesce(p_text,'') ~ '\y(PNR|pnr|Pnr|RECORD LOCATOR|Record Locator|record locator)\y[^A-Za-z0-9]{0,6}(?=[A-Z]*[0-9])[A-Z0-9]{6}\y'
                    or t ~ '[0-9]{2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) [a-z]{6} (hk|hl|dk|kk|tk|sc|ss)[0-9]'
                    -- Amadeus passenger line "1.JOBANPREET SINGH/MR" (the booking code line may have no "PNR" label)
                    or coalesce(p_text,'') ~ '(^|\n)[ \t]*1\.[ \t]*[A-Za-z][A-Za-z .''-]*/[A-Za-z]') then
      return query select 'pnr_created','PNR created','out_pnr','high','staff sent the PNR / booking code'; return; end if;
    if rk = 0 then
      if price then return query select 'follow_up','Quote Sent','out_price','high','staff sent a fare / price'; return; end if;
      -- a PDF is NOT blindly a quote: a ticket / itinerary PDF (or any PDF that does not say quote / offer / fare) is left alone - the CRM reads the PDF text and decides
      if hasdoc and (t !~ '\ypdfdoc\y' or (t ~ '\yquotedoc\y' and t !~ '\yticketdoc\y')) then return query select 'follow_up','Quote Sent','out_attachment','med','staff sent a file or photo (probably a quote)'; return; end if;
    end if;
    return;
  end if;

  ---------- incoming (client -> staff) ----------
  -- Payment receipt
  -- payment words / receipts move the lead to "Payment to confirm" (NEVER to "Payment received": staff checks the bank first) and also raise the orange tag
  if rk <> 5 then
    if pay_w and pay_d and not neg then
      return query select 'payment_receipt','Payment to confirm','pay_text','med','Payment Verification Needed: client says payment is done'; return; end if;
    if hasdoc and pay_w and not neg then
      return query select 'payment_receipt','Payment to confirm','pay_attach_word','med','Payment Verification Needed: client sent a file/photo with a payment word'; return; end if;
    if hasdoc and t = '' and coalesce(p_stage,'') in ('Ready to Issue','PNR created','PNR Hold','Waiting client','Issued','Ticket Issued') then
      return query select 'needs_review',null::text,'attachment_after_accept','low','File/photo received: payment proof or passport? Please check'; return; end if;
  end if;
  -- a voice note after the quote: nobody can read it automatically, so staff must listen (orange tag, the AI is not asked)
  if coalesce(p_kind,'') = 'audio' and rk between 1 and 3 then
    return query select 'needs_review',null::text,'voice_note','low','Voice message: please listen (accepting, paying or asking?)'; return; end if;
  -- Flight change
  if fc then
    if booked then return query select 'flight_change','Date Change','change_words','high','client asks for change / cancel / refund / correction after booking'; return; end if;
    return query select 'needs_review',null::text,'change_words_prebooking','low','change / cancel words before any booking'; return;
  end if;
  -- Accepts the fare
  if acc then
    if rk = 1 and not accneg then return query select 'ticket_issue','Ready to Issue','accept_words','high','client accepted the fare and asks to book / issue'; return; end if;
    if rk = 1 then return query select 'follow_up','Quote Sent','considering','high','client is thinking / asking about the quote'; return; end if;
    if rk = 0 then return query select 'new_inquiry','New query','inquiry','med','booking words but no quote sent yet'; return; end if;
    return;
  end if;
  -- Attachment with no clear meaning
  if hasdoc and rk = 1 and t = '' then
    return query select 'needs_review',null::text,'attachment_after_quote','low','file/photo after quote: payment, passport or something else?'; return; end if;
  -- Short "ok" after a quote
  if rk = 1 and ack then
    return query select 'needs_review',null::text,'short_ack','low','short reply after quote: accepting or only acknowledging?'; return; end if;
  -- Normal talk
  if rk = 1 then return query select 'follow_up','Quote Sent','after_quote','med','client talking about the quote'; return; end if;
  if rk = 0 then return query select 'new_inquiry','New query','inquiry','med','fresh fare / route question or general chat'; return; end if;
  return;
end $$;

-- ===== 2) APPLY (checks safety rules, writes the audit trail; idempotent per message) =====
create or replace function public.wa_apply_stage(p_lead uuid, p_wa_id text, p_cat text, p_target text, p_rule text, p_conf text, p_reason text, p_src text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  d jsonb; cur text; rk int; nowms bigint := (extract(epoch from now())*1000)::bigint; ok boolean := false; payok boolean := false;
  mark text := ' #msg:' || coalesce(p_wa_id,'') || ':' || coalesce(p_src,'rule') || '#'; nm text;
begin
  select data into d from public.leads where id = p_lead for update;
  if d is null then return 'no lead'; end if;
  if exists (select 1 from public.activity_log where lead_id = p_lead and action like 'auto_stage%' and detail like '%' || mark) then return 'duplicate'; end if;
  cur := coalesce(d->>'status',''); rk := public.wa_rank(cur); nm := coalesce(d->>'name','');
  if rk = 9 or coalesce(d->>'closed','false') = 'true' then return 'skipped'; end if;
  if (d->>'stLock') ~ '^[0-9]+$' and nowms - (d->>'stLock')::bigint < 7200000 then return 'locked'; end if;   -- staff changed the stage by hand in the last 2 hours

  payok := p_cat = 'payment_receipt' and p_target = 'Payment to confirm' and rk <= 3 and cur <> 'Payment to confirm';
  perform set_config('app.restoring','1',true);
  if p_cat = 'needs_review' or (p_cat = 'payment_receipt' and not payok) then
    -- a later unclear message must not replace an open "Payment Verification Needed" flag
    update public.leads set data = data || jsonb_build_object('review', true,
        'reviewWhy', case when coalesce(d->>'review','false') = 'true' and coalesce(d->>'reviewWhy','') like 'Payment Verification Needed%' and p_reason not like 'Payment Verification Needed%' then d->>'reviewWhy' else p_reason end,
        'reviewMsg', p_wa_id, 'reviewAt', nowms) where id = p_lead;
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
      values (null, 'auto_stage', p_lead, nm, 'Needs review: ' || p_reason || ' (rule ' || p_rule || ')' || mark);
    perform set_config('app.restoring','',true); return 'review';
  end if;

  ok := case p_target
    when 'Quote Sent'       then rk = 0
    when 'Ready to Issue'   then rk <= 1
    when 'PNR created'      then rk <= 2
    when 'Payment to confirm' then payok
    when 'Document Received' then rk <= 2 and cur <> 'Document Received'
    when 'Date Change'      then rk in (3,4,5)
    else false end;
  if not ok then
    if coalesce((d->>'review')::boolean,false) and p_src = 'ai' then
      update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object('review', false) where id = p_lead;
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
        values (null, 'auto_stage', p_lead, nm, 'AI checked: stage kept as ' || cur || ' (' || p_cat || '). ' || coalesce(p_reason,'') || mark);
    end if;
    perform set_config('app.restoring','',true); return 'no change';
  end if;

  update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object(
      'status', p_target, 'upd', nowms, 'review', (p_cat = 'payment_receipt'),
      'autoStage', jsonb_build_object('from', cur, 'to', p_target, 'cat', p_cat, 'rule', p_rule, 'why', p_reason, 'src', p_src, 'at', nowms, 'msg', p_wa_id)
    ) || case when p_cat = 'payment_receipt' then jsonb_build_object('reviewWhy', p_reason, 'reviewMsg', p_wa_id, 'reviewAt', nowms) else '{}'::jsonb end where id = p_lead;
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (null, 'auto_stage', p_lead, nm, cur || ' -> ' || p_target || ' | ' || p_reason || ' (rule ' || p_rule || ', ' || p_src || ')' || mark);
  insert into public.lead_notes(lead_id, text, created_by)   -- visible audit line inside the chat
    values (p_lead, 'Auto-sort: ' || cur || ' -> ' || p_target || ' (' || p_reason || ')', null);
  perform set_config('app.restoring','',true);
  return 'moved';
end $$;
revoke all on function public.wa_apply_stage(uuid,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_apply_stage(uuid,text,text,text,text,text,text,text) to service_role;

-- ===== 2b) Repeat client: a client whose ticket is already Issued / Payment received asks for a NEW ticket =====
-- the new request becomes a NEW lead (New query, same staff); the finished lead is left as it is.
create or replace function public.wa_is_new_trip(p_text text, p_dir text default 'in') returns boolean
language plpgsql immutable as $$
declare t text := lower(coalesce(p_text,'')); route boolean; dt boolean;
begin
  if length(t) < 4 then return false; end if;
  route := t ~ '\y[a-z]{3,}\s+(to|se|ton|tak|nu|ko)\s+[a-z]{3,}\y';
  dt := t ~ '\y[0-9]{1,2}\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\y' or t ~ '\y(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+[0-9]{1,2}\y';
  if p_dir = 'out' then
    -- staff sends a fare for a new trip (route or dates in it); payment reminders are not a new trip
    return (route or dt) and not (t ~ '\y(payment|paymnt|pending|paid|receipt|bonifico|iban)\y');
  end if;
  -- after-sale talk (changes, cancel, refund, payment, thanks) is NOT a new ticket
  if t ~ '\y(cancel\w*|refund\w*|reschedul\w*|change|correction|bonifico|payment|paymnt|paid|receipt|thanks|thank|shukriya|dhanwad)\y'
     and t !~ '\y(new|naya|nawa|nawi|nayi|naye|hor|another)\y' then return false; end if;
  if t ~ '\y(new|naya|nawa|nawi|nayi|naye|hor|ik hor|ek aur|another|one more|fer|phir)\s+(ticket|tickets|tkt|booking|flight|fare|rate)\y' then return true; end if;
  if t ~ '(ਨਵੀਂ|ਨਵੀ|ਨਵਾਂ|ਹੋਰ|नई|नया|नयी).{0,8}(ਟਿਕਟ|टिकट)' or (t ~ '(ਟਿਕਟ|टिकट)' and t ~ '(ਚਾਹੀਦ|चाहिए|चाहिये|चाहिए)') then return true; end if;
  if (t ~ '\y(ticket|tickets|tkt|fare|fares|rate|rates|price|flight|flights|booking)\y' or t ~ '(ਟਿਕਟ|ਰੇਟ|ਕਿਰਾਇਆ|टिकट|रेट|किराया)') and (route or dt) then return true; end if;
  if t ~ '\y(i want|want|need|chahida|chahide|chahiye|chaida|chahidi|lena|lene|karni|karwani|krni|buy|purchase)\y'
     and t ~ '\y(ticket|tickets|tkt|flight|booking)\y' then return true; end if;
  return false;
end $$;

-- ===== 3) wa_ingest now classifies every new message (new 7th argument p_kind = text / image / document ...) =====
drop function if exists public.wa_ingest(text,text,text,text,text,uuid);
drop function if exists public.wa_ingest(text,text,text,text,text,uuid,text);
drop function if exists public.wa_ingest(text,text,text,text,text,uuid,text,jsonb);
-- p_media (optional) = {"path":"wa/in/xxx.jpg","type":"image|document","mime":"image/jpeg","name":"file.pdf"}  (file already saved in the private 'screenshots' bucket)
create or replace function public.wa_ingest(p_wa_id text, p_phone text, p_name text, p_text text, p_dir text, p_by uuid default null, p_kind text default 'text', p_media jsonb default null, p_recv timestamptz default null, p_prov timestamptz default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k text := right(regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), 10);
  lid uuid; ldata jsonb; nm text; asg text; msg text; c record; rr uuid; who text; mt text := nullif(p_media->>'type',''); shown text;
  rep boolean := false; oldid uuid; oldd jsonb;
begin
  if k = '' or length(k) < 6 then return null; end if;
  if exists (select 1 from public.wa_inbox where wa_id = p_wa_id) then return null; end if;

  select id, data into lid, ldata from public.leads
   where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     and coalesce(data->>'closed','false') <> 'true'
     and coalesce(data->>'status','') not in ('Info','Cancelled')
   order by created_at desc limit 1;

  if lid is null and p_dir <> 'in' then
    select id, data into lid, ldata from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
  end if;

  -- repeat client: the found lead is already finished (Issued / Payment received / closed) and this message is a NEW trip -> new lead
  if lid is not null and (public.wa_rank(ldata->>'status') in (4,5) or coalesce(ldata->>'closed','false') = 'true')
     and public.wa_is_new_trip(p_text, p_dir)
     and (p_dir = 'in' or exists (select 1 from public.wa_classify('New query', 'out', p_kind, p_text) q where q.rule = 'out_price')) then
    rep := true; oldid := lid; oldd := ldata; lid := null;
  end if;

  if lid is null then
    if p_dir <> 'in' and not rep then return null; end if;
    lid := gen_random_uuid();
    select data->>'name' into nm from public.leads
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
     order by created_at desc limit 1;
    if coalesce((select value from public.crm_settings where key='new_lead_assign'),'first_quote') = 'round_robin' then rr := public.wa_pick_staff(); end if;
    if rep and coalesce(oldd->>'assigneeId','') <> '' then rr := null; end if;   -- repeat client keeps the same staff member
    insert into public.leads(id, data) values (lid, jsonb_build_object(
      'name', coalesce(nullif(nm,''), nullif(p_name,''), '+' || regexp_replace(p_phone, '\D', '', 'g')),
      'phone', '+' || regexp_replace(p_phone, '\D', '', 'g'),
      'status', 'New query', 'takenBy', 'WhatsApp',
      'created', (extract(epoch from now()) * 1000)::bigint)
      || case when rr is not null then jsonb_build_object('assigneeId', rr::text, 'assignee', (select coalesce(nullif(full_name,''), email) from public.profiles where id = rr)) else '{}'::jsonb end
      || case when rep then jsonb_build_object('repeat', true, 'prevLead', oldid::text)
              || case when coalesce(oldd->>'assigneeId','') <> '' then jsonb_build_object('assigneeId', oldd->>'assigneeId', 'assignee', oldd->>'assignee') else '{}'::jsonb end
         else '{}'::jsonb end);
    ldata := (select data from public.leads where id = lid);
    if rep then
      insert into public.lead_notes(lead_id, text, created_by) values (lid, 'Repeat client: new ticket request. Previous booking was "' || coalesce(oldd->>'status','') || '" - that lead is left as it was.', null);
      insert into public.lead_notes(lead_id, text, created_by) values (oldid, 'Client asked for a NEW ticket - a new lead was created automatically.', null);
      insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
        values (null, 'repeat_client', lid, coalesce(ldata->>'name',''), 'New lead for repeat client (previous lead was ' || coalesce(oldd->>'status','') || ')');
    end if;
  end if;

  if p_dir = 'in' and nullif(trim(coalesce(p_name,'')),'') is not null then
    update public.leads
       set data = jsonb_set(data, '{name}', to_jsonb(trim(p_name)))
     where right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10) = k
       and (coalesce(trim(data->>'name'),'') = '' or coalesce(data->>'name','') ~ '^[+0-9 ()-]+$');
    ldata := (select data from public.leads where id = lid);
  end if;

  if p_by is not null then perform set_config('app.restoring', '1', true); end if;
  shown := case when mt is not null
                then coalesce(nullif(p_text,''), case mt when 'image' then chr(128247) || ' Photo' when 'audio' then chr(127908) || ' Voice message' else chr(128196) || ' ' || coalesce(nullif(p_media->>'name',''),'Document') end)
                else coalesce(nullif(p_text,''), '[message]') end;
  insert into public.lead_notes(lead_id, text, image, media_type, mime_type, file_name, wa_id, created_by, recv_at, prov_at)
  values (lid, case when p_dir = 'in' then 'WhatsApp ' || chr(8601) || ' ' else 'WhatsApp ' || chr(8599) || ' ' end || shown,
          case when mt is not null and coalesce(p_media->>'path','') <> '' then 'sb:' || (p_media->>'path') else null end,
          case when coalesce(p_media->>'path','') <> '' or coalesce(p_media->>'pending','') = 'true' then mt else null end, nullif(p_media->>'mime',''), nullif(p_media->>'name',''), p_wa_id, p_by, p_recv, p_prov);
  perform set_config('app.restoring', '', true);
  if p_by is not null and p_dir = 'out' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (p_by, 'wa_reply', lid, coalesce(ldata->>'name',''), left(coalesce(p_text,''), 200));
  end if;
  insert into public.wa_inbox(wa_id, phone, lead_id, direction, body, message_type, storage_path, mime_type, file_name, caption)
  values (p_wa_id, regexp_replace(coalesce(p_phone,''), '\D', '', 'g'), lid, p_dir, left(shown, 2000), coalesce(mt, case when p_kind in ('image','document') then p_kind else 'text' end),
          nullif(p_media->>'path',''), nullif(p_media->>'mime',''), nullif(p_media->>'name',''), case when mt is not null then nullif(p_text,'') end);

  -- automatic stage sorting (never breaks message saving)
  begin
    select * into c from public.wa_classify(ldata->>'status', p_dir, p_kind,
      coalesce(p_text,'') || case when mt = 'document' and p_dir = 'out' then public.wa_docmark(p_media->>'name', p_media->>'mime', p_text) else '' end || case when mt is not null and coalesce(p_media->>'name','') ~* '(bonifico|bonifc|payment|pagamento|receipt|ricevuta|transfer|trasferimento|sct|swift|iban|neft|imps|upi|paid)' then ' payment receipt' else '' end);
    if c.cat is not null then
      perform public.wa_apply_stage(lid, p_wa_id, c.cat, c.target, c.rule, c.conf, c.reason, 'rule');
    end if;
    -- first quote sent from the CRM: that staff member keeps this lead (an existing owner is never replaced)
    if p_dir = 'out' and p_by is not null and c.cat = 'follow_up' and c.rule in ('out_price','out_attachment')
       and coalesce(ldata->>'assigneeId','') = '' then
      select coalesce(nullif(full_name,''), email) into who from public.profiles where id = p_by and active;
      if who is not null then
        perform set_config('app.restoring','1',true);
        update public.leads set data = data || jsonb_build_object('assigneeId', p_by::text, 'assignee', who) where id = lid;
        insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
          values (p_by, 'assigned', lid, coalesce(ldata->>'name',''), who || ' (first quote sent)');
        perform set_config('app.restoring','',true);
      end if;
    end if;
  exception when others then raise warning 'auto stage failed: %', sqlerrm;
  end;

  -- FOLLOW-UP TIMER: a client reply while the lead is "Quote Sent" / "Follow-up" restarts the 24-hour clock (after the stage rules above had their chance to move it).
  -- A new quote sent by staff does the same. If the lead was in "Follow-up" and the client answers, it goes back to "Quote Sent".
  begin
    declare cs text; fresh boolean := false;
    begin
      select data->>'status' into cs from public.leads where id = lid;
      if cs in ('Quote Sent','Follow-up') then
        fresh := (p_dir = 'in' and coalesce(p_kind,'') <> 'reaction') or exists (select 1 from public.wa_classify('New query', 'out', p_kind, coalesce(p_text,'') || case when mt = 'document' then public.wa_docmark(p_media->>'name', p_media->>'mime', p_text) else '' end) q where q.rule in ('out_price','out_attachment'));
        if fresh then
          perform set_config('app.restoring','1',true);
          if cs = 'Follow-up' then
            update public.leads set data = (data - 'autoStage') || jsonb_build_object('status','Quote Sent') where id = lid;   -- the database trigger restarts quoted_at
            insert into public.lead_notes(lead_id, text, created_by) values (lid, case when p_dir = 'in' then 'Client replied - back to Quote sent, 24-hour timer restarted' else 'New quote sent - back to Quote sent, 24-hour timer restarted' end, null);
          else
            update public.leads set quoted_at = now(), suggested_followup = null where id = lid;
          end if;
          perform set_config('app.restoring','',true);
        elsif cs = 'Follow-up' and p_dir = 'out' then      -- staff already followed up: the AI draft is no longer needed
          update public.leads set suggested_followup = null where id = lid and suggested_followup is not null;
        end if;
      end if;
    end;
  exception when others then raise warning 'follow-up timer failed: %', sqlerrm;
  end;

  asg := coalesce(ldata->>'assigneeId', '');
  nm := coalesce(ldata->>'name', 'client');
  if p_dir = 'in' and asg ~ '^[0-9a-fA-F-]{36}$' then
    msg := 'New WhatsApp from ' || nm || ': ' || left(coalesce(p_text,''), 60);
    insert into public.notifications(user_id, lead_id, message)
    select p.id, lid, msg from public.profiles p where p.id = asg::uuid and p.active;
  end if;
  return lid;
end $$;
revoke all on function public.wa_ingest(text,text,text,text,text,uuid,text,jsonb,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.wa_ingest(text,text,text,text,text,uuid,text,jsonb,timestamptz,timestamptz) to service_role;

-- ===== 4) AI fallback helpers (used by the whatsapp-webhook function when ANTHROPIC_API_KEY is set) =====
create or replace function public.wa_ai_pending(p_wa_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; d jsonb;
begin
  select lead_id, body, direction into r from public.wa_inbox where wa_id = p_wa_id;
  if r.lead_id is null then return null; end if;
  select data into d from public.leads where id = r.lead_id;
  if coalesce((d->>'review')::boolean,false) is not true or d->>'reviewMsg' is distinct from p_wa_id or coalesce(d->>'reviewWhy','') like 'Payment Verification Needed%' or coalesce(d->>'reviewWhy','') like 'Voice message%' then return null; end if;
  return jsonb_build_object('lead', r.lead_id, 'name', d->>'name', 'stage', d->>'status', 'text', r.body, 'dir', r.direction,
    'history', (select coalesce(jsonb_agg(x.text order by x.at desc), '[]'::jsonb) from (select text, created_at as at from public.lead_notes where lead_id = r.lead_id order by created_at desc limit 8) x));
end $$;
revoke all on function public.wa_ai_pending(text) from public, anon, authenticated;
grant execute on function public.wa_ai_pending(text) to service_role;

create or replace function public.wa_ai_apply(p_wa_id text, p_cat text, p_conf text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare lid uuid; tg text;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id;
  if lid is null then return 'no lead'; end if;
  if p_cat not in ('follow_up','ticket_issue','payment_receipt','flight_change','new_inquiry') or p_conf not in ('high','medium') then return 'left for review'; end if;
  if p_cat = 'payment_receipt' then   -- the AI may move to "Payment to confirm" and raise the tag, never to "Payment received"
    return public.wa_apply_stage(lid, p_wa_id, 'payment_receipt', 'Payment to confirm', 'ai_payment', 'med', 'Payment Verification Needed: ' || left(coalesce(p_reason,''),140), 'ai');
  end if;
  tg := case p_cat when 'follow_up' then 'Quote Sent' when 'ticket_issue' then 'Ready to Issue' when 'flight_change' then 'Date Change' else 'New query' end;
  return public.wa_apply_stage(lid, p_wa_id, p_cat, tg, 'ai_' || p_cat, 'med', left(coalesce(p_reason,'AI decision'),160), 'ai');
end $$;
revoke all on function public.wa_ai_apply(text,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_ai_apply(text,text,text,text) to service_role;

-- ===== 5) Manual override from the CRM screen =====
create or replace function public.lead_undo_stage(p_lead uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb; a jsonb;
begin
  if not public.is_active() then raise exception 'not allowed'; end if;
  select data into d from public.leads where id = p_lead for update;
  a := d->'autoStage';
  if a is null then return; end if;
  update public.leads set data = (data - 'autoStage' - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object(
    'status', a->>'from', 'review', false, 'stLock', (extract(epoch from now())*1000)::bigint, 'upd', (extract(epoch from now())*1000)::bigint) where id = p_lead;
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail)
    values (auth.uid(), 'auto_stage_undo', p_lead, d->>'name', (a->>'to') || ' -> ' || (a->>'from') || ' (undo of auto-sort)');
end $$;
revoke all on function public.lead_undo_stage(uuid) from public, anon;
grant execute on function public.lead_undo_stage(uuid) to authenticated;

-- ===== 6) AI log: every message that was sent to the AI, and what the AI answered =====
create table if not exists public.ai_log (
  id bigserial primary key, at timestamptz not null default now(),
  wa_id text, lead_id uuid, lead_name text, stage text, msg text,
  answer_cat text, answer_conf text, answer_reason text, result text, src text not null default 'live');
alter table public.ai_log enable row level security;
revoke all on public.ai_log from anon, authenticated;

create or replace function public.ai_log_add(p_wa_id text, p_lead uuid, p_name text, p_stage text, p_msg text, p_cat text, p_conf text, p_reason text, p_result text, p_src text default 'live') returns void
language sql security definer set search_path = public as $$
  insert into public.ai_log(wa_id, lead_id, lead_name, stage, msg, answer_cat, answer_conf, answer_reason, result, src)
  values (p_wa_id, p_lead, p_name, p_stage, left(p_msg,300), p_cat, p_conf, left(p_reason,200), p_result, p_src);
$$;
revoke all on function public.ai_log_add(text,uuid,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ai_log_add(text,uuid,text,text,text,text,text,text,text,text) to service_role;

create or replace function public.ai_log_list(p_limit int default 40) returns setof public.ai_log
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select * from public.ai_log order by id desc limit least(coalesce(p_limit,40),200);
end $$;
revoke all on function public.ai_log_list(int) from public, anon;
grant execute on function public.ai_log_list(int) to authenticated;

-- ===== 7) Old chats: PREVIEW first, nothing changes until an admin presses Apply =====
create table if not exists public.wa_backfill (
  lead_id uuid primary key, lead_name text, phone text, cur_stage text, new_stage text, cat text, rule text, reason text,
  msg_text text, msg_at timestamptz, wa_id text, src text not null default 'rule', status text not null default 'proposed', made_at timestamptz not null default now());
alter table public.wa_backfill enable row level security;
revoke all on public.wa_backfill from anon, authenticated;

-- replays the last p_days of WhatsApp messages of every open lead through the same rules (forward-only), and only WRITES THE PROPOSAL into wa_backfill
create or replace function public.wa_backfill_preview(p_days int default 30) returns int
language plpgsql security definer set search_path = public as $$
declare l record; m record; c record; cur text; st text; rk int; ok boolean; n int := 0;
  fcat text; frule text; freason text; fwa text; fmsg text; fat timestamptz; revc record; hasrev boolean; moved boolean;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  delete from public.wa_backfill where true;
  for l in select id, data from public.leads where coalesce(data->>'closed','false') <> 'true' and public.wa_rank(data->>'status') <> 9 loop
    cur := coalesce(l.data->>'status',''); st := cur; moved := false; hasrev := false; fwa := null;
    for m in select wa_id, direction, body, coalesce(message_type,'text') as kind, at, file_name, mime_type from public.wa_inbox
              where lead_id = l.id and at > now() - make_interval(days => greatest(1, least(coalesce(p_days,30), 365))) order by at, wa_id loop
      select * into c from public.wa_classify(cur, m.direction, m.kind, coalesce(m.body,'') || case when m.kind = 'document' and m.direction = 'out' then public.wa_docmark(m.file_name, m.mime_type, m.body) else '' end);
      if c.cat is null then continue; end if;
      if c.cat = 'needs_review' then
        hasrev := true; fcat := c.cat; frule := c.rule; freason := c.reason; fwa := m.wa_id; fmsg := m.body; fat := m.at;
      else
        hasrev := false;
        if c.target is not null then
          rk := public.wa_rank(cur);
          ok := case c.target when 'Quote Sent' then rk = 0 when 'Ready to Issue' then rk <= 1 when 'PNR created' then rk <= 2 when 'Payment to confirm' then (rk <= 3 and cur <> 'Payment to confirm') when 'Date Change' then rk in (3,4,5) else false end;
          if ok then cur := c.target; moved := true; fcat := c.cat; frule := c.rule; freason := c.reason; fwa := m.wa_id; fmsg := m.body; fat := m.at; end if;
        end if;
      end if;
    end loop;
    if moved and cur <> st then
      insert into public.wa_backfill(lead_id, lead_name, phone, cur_stage, new_stage, cat, rule, reason, msg_text, msg_at, wa_id)
        values (l.id, l.data->>'name', l.data->>'phone', st, cur, fcat, frule, freason, left(coalesce(fmsg,''),200), fat, fwa);
      n := n + 1;
    elsif hasrev and coalesce(l.data->>'review','false') <> 'true' then
      insert into public.wa_backfill(lead_id, lead_name, phone, cur_stage, new_stage, cat, rule, reason, msg_text, msg_at, wa_id)
        values (l.id, l.data->>'name', l.data->>'phone', st, null, 'needs_review', frule, freason, left(coalesce(fmsg,''),200), fat, fwa);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.wa_backfill_preview(int) from public, anon;
grant execute on function public.wa_backfill_preview(int) to authenticated;

create or replace function public.wa_backfill_list() returns setof public.wa_backfill
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return query select * from public.wa_backfill where status in ('proposed','applied','moved','review','locked','no change','duplicate','skipped') order by (new_stage is null), msg_at desc;
end $$;
revoke all on function public.wa_backfill_list() from public, anon;
grant execute on function public.wa_backfill_list() to authenticated;

-- applies ONLY the leads the admin ticked, through the normal safe path (2h lock, forward-only, audit log + Undo all still work)
create or replace function public.wa_backfill_apply(p_leads uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; res text; mv int := 0; rv int := 0; sk int := 0;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  for r in select * from public.wa_backfill where lead_id = any(p_leads) and status = 'proposed' loop
    res := public.wa_apply_stage(r.lead_id, r.wa_id, r.cat, r.new_stage, coalesce(r.rule,'backfill'), 'med', coalesce(r.reason,'old chat'), 'backfill');
    update public.wa_backfill set status = res where lead_id = r.lead_id;
    if res = 'moved' then mv := mv + 1; elsif res = 'review' then rv := rv + 1; else sk := sk + 1; end if;
  end loop;
  return jsonb_build_object('moved', mv, 'review_tags', rv, 'skipped', sk);
end $$;
revoke all on function public.wa_backfill_apply(uuid[]) from public, anon;
grant execute on function public.wa_backfill_apply(uuid[]) to authenticated;

-- the AI pass over unclear preview rows (called by the crm-ai Edge Function only)
create or replace function public.wa_backfill_ai_set(p_lead uuid, p_cat text, p_conf text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare r record; tg text; rk int; ok boolean;
begin
  select * into r from public.wa_backfill where lead_id = p_lead;
  if r.lead_id is null then return 'none'; end if;
  if p_conf not in ('high','medium') or p_cat not in ('follow_up','ticket_issue','payment_receipt','flight_change','new_inquiry') then
    update public.wa_backfill set src = 'ai', reason = 'AI also unsure: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'unsure'; end if;
  if p_cat = 'payment_receipt' then
    if public.wa_rank(r.cur_stage) <= 3 and r.cur_stage <> 'Payment to confirm' then
      update public.wa_backfill set src = 'ai', cat = 'payment_receipt', new_stage = 'Payment to confirm', rule = 'ai_payment', reason = 'Payment Verification Needed: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'payment_move'; end if;
    update public.wa_backfill set src = 'ai', rule = 'ai_payment', reason = 'Payment Verification Needed: ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'payment'; end if;
  tg := case p_cat when 'follow_up' then 'Quote Sent' when 'ticket_issue' then 'Ready to Issue' when 'flight_change' then 'Date Change' else 'New query' end;
  rk := public.wa_rank(r.cur_stage);
  ok := case tg when 'Quote Sent' then rk = 0 when 'Ready to Issue' then rk <= 1 when 'Date Change' then rk in (3,4,5) else false end;
  if ok then
    update public.wa_backfill set src = 'ai', cat = p_cat, new_stage = tg, rule = 'ai_' || p_cat, reason = left(coalesce(p_reason,'AI decision'),160) where lead_id = p_lead; return 'move';
  end if;
  update public.wa_backfill set src = 'ai', status = 'skipped', reason = 'AI: stage stays ' || r.cur_stage || '. ' || left(coalesce(p_reason,''),120) where lead_id = p_lead; return 'keep';
end $$;
revoke all on function public.wa_backfill_ai_set(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_backfill_ai_set(uuid,text,text,text) to service_role;

-- ===== 8) SPEED: the message is saved first, the photo / voice note / PDF is attached a moment later =====
-- webhook calls wa_ingest with p_media = {"type":"image","pending":true,"name":"..."}  (the chat shows "Loading..."), then wa_attach_media when the file is saved
create or replace function public.wa_attach_media(p_wa_id text, p_media jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare ty text := coalesce(p_media->>'type',''); ph text := chr(128247) || ' Photo'; vo text := chr(127908) || ' Voice message';
begin
  if coalesce(p_media->>'path','') <> '' then
    update public.lead_notes set image = 'sb:' || (p_media->>'path'), media_type = ty, mime_type = nullif(p_media->>'mime',''), file_name = nullif(p_media->>'name','') where wa_id = p_wa_id;
    update public.wa_inbox set storage_path = p_media->>'path', mime_type = nullif(p_media->>'mime',''), file_name = nullif(p_media->>'name','') where wa_id = p_wa_id;
    return 'attached';
  end if;
  -- the file could not be saved: show the old fallback line (a caption, if there was one, stays)
  update public.lead_notes set media_type = null,
         text = case when text ~ ('^WhatsApp . (' || ph || '|' || vo || '|' || chr(128196) || ' .*)$')
                     then substr(text, 1, 11) || '[' || coalesce(nullif(ty,''), 'file') || ' received - open WhatsApp to see it]' else text end
   where wa_id = p_wa_id and image is null;
  return 'failed';
end $$;
revoke all on function public.wa_attach_media(text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_attach_media(text,jsonb) to service_role;

-- indexes so the lookups behind every message stay fast as the data grows
create index if not exists leads_phone10_idx      on public.leads ((right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10)));
create index if not exists leads_created_idx      on public.leads (created_at desc);
create index if not exists lead_notes_lead_idx    on public.lead_notes (lead_id, created_at desc);
create index if not exists lead_notes_created_idx on public.lead_notes (created_at desc);
create index if not exists lead_notes_waid_idx    on public.lead_notes (wa_id) where wa_id is not null;
create index if not exists wa_inbox_waid_idx      on public.wa_inbox (wa_id);
create index if not exists wa_inbox_lead_idx      on public.wa_inbox (lead_id, direction, at desc);
create index if not exists activity_lead_idx      on public.activity_log (lead_id, action);

-- ===== 9) TICKS: sent / delivered / read (blue) for messages sent from the CRM or the phone =====
alter table public.lead_notes add column if not exists wa_status text;
create or replace function public.wa_set_status(p_wa_id text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare nr int := case lower(coalesce(p_status,'')) when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end;
begin
  if nr = 0 then return; end if;
  -- only forward (sent -> delivered -> read); "failed" always wins
  update public.lead_notes set wa_status = lower(p_status)
   where wa_id = p_wa_id
     and (nr = 9 or coalesce(case wa_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 9 else 0 end, 0) < nr)
     and coalesce(wa_status,'') <> 'failed';
end $$;
revoke all on function public.wa_set_status(text,text) from public, anon, authenticated;
grant execute on function public.wa_set_status(text,text) to service_role;

-- ===== 10) EDITED / DELETED messages: the original chat line is updated instead of a "[edit received]" line =====
create or replace function public.wa_edit_message(p_orig text, p_text text, p_deleted boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare pre text; r record; nt text;
begin
  select id, text into r from public.lead_notes where wa_id = p_orig limit 1;
  if not found then return 'missing'; end if;
  pre := case when r.text like 'WhatsApp ' || chr(8601) || '%' then 'WhatsApp ' || chr(8601) || ' '
              when r.text like 'WhatsApp ' || chr(8599) || '%' then 'WhatsApp ' || chr(8599) || ' ' else '' end;
  nt := case when p_deleted then chr(128683) || ' This message was deleted' else coalesce(p_text,'') || ' (edited)' end;
  update public.lead_notes set text = pre || nt where id = r.id;
  update public.wa_inbox set body = case when p_deleted then '' else coalesce(p_text,'') end where wa_id = p_orig;
  return 'edited';
end $$;
revoke all on function public.wa_edit_message(text,text,boolean) from public, anon, authenticated;
grant execute on function public.wa_edit_message(text,text,boolean) to service_role;

-- ===== 11) AI looks INSIDE photos / PDFs the client sends (done by the whatsapp-webhook function) =====
-- payment proof  -> note with amount / currency / reference + stage "Payment to confirm" (never "Payment received")
-- passport / ID / permesso / visa -> note with the name(s) + document type + stage "Document Received" (no document numbers are stored)
create or replace function public.wa_media_result(p_wa_id text, p_res jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  lid uuid; ldata jsonb; nm text; kind text := lower(coalesce(p_res->>'kind','')); conf text := lower(coalesce(p_res->>'confidence','low'));
  mark text := ' #msg:' || coalesce(p_wa_id,'') || ':vision#'; line text; names text; dt text; amt text; cur text; refn text; dte text; r text; payline text; sp text; el jsonb; expd text; warn boolean := false;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id and direction = 'in';
  if lid is null then return 'no lead'; end if;
  select data into ldata from public.leads where id = lid;
  if ldata is null then return 'no lead'; end if;
  if exists (select 1 from public.activity_log where lead_id = lid and action = 'media_ai' and detail like '%' || mark) then return 'duplicate'; end if;
  nm := coalesce(ldata->>'name','');
  if kind not in ('payment','identity') or conf = 'low' then
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'AI looked at the file: ' || coalesce(nullif(kind,''),'unclear') || ' (' || conf || ')' || mark);
    return 'unclear';
  end if;

  if kind = 'payment' then
    amt := nullif(left(trim(coalesce(p_res->>'amount','')), 30), ''); cur := nullif(upper(left(trim(coalesce(p_res->>'currency','')), 5)), '');
    refn := nullif(left(trim(coalesce(p_res->>'reference','')), 60), ''); dte := nullif(left(trim(coalesce(p_res->>'date','')), 30), '');
    payline := trim(both ' ' from coalesce(amt || ' ', '') || coalesce(cur, ''));
    line := 'Payment proof (AI read): amount ' || coalesce(nullif(payline,''), 'not readable') || ' | reference ' || coalesce(refn, 'not found') || coalesce(' | date ' || dte, '')
            || '. Check the bank account, then mark Payment received.';
    insert into public.lead_notes(lead_id, text, created_by) values (lid, line, null);
    insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'payment proof: ' || coalesce(nullif(payline,''),'?') || ' ref ' || coalesce(refn,'?') || mark);
    r := public.wa_apply_stage(lid, p_wa_id, 'payment_receipt', 'Payment to confirm', 'ai_vision_payment', 'med',
           'Payment Verification Needed: payment proof' || coalesce(' of ' || nullif(payline,''), '') || coalesce(' (ref ' || refn || ')', ''), 'vision');
    return 'payment:' || r;
  end if;

  -- identity document
  dt := case lower(coalesce(p_res->>'doc_type',''))
          when 'passport' then 'Passport' when 'id_card' then 'ID card' when 'residence_permit' then 'Residence permit (Permesso di Soggiorno)' when 'visa' then 'Visa' else 'Identity document' end;
  begin   -- structured passenger data (name, number, birth date, expiry) goes into lead_documents (needs docs-setup.sql)
    select path_ into sp from (select storage_path as path_ from public.wa_inbox where wa_id = p_wa_id) q;
    for el in select value from jsonb_array_elements(case when jsonb_typeof(p_res->'passengers') = 'array' then p_res->'passengers' else '[]'::jsonb end) loop
      perform public.doc_save(lid, p_wa_id, sp, el || jsonb_build_object('doc_type', coalesce(el->>'doc_type', p_res->>'doc_type')), 'ai');
    end loop;
    select string_agg(passenger_full_name, ', '), string_agg(to_char(passport_expiry, 'YYYY-MM-DD'), ', '), coalesce(bool_or(passport_expiry_warning), false)
      into names, expd, warn from public.lead_documents where lead_id = lid and source_wa_id = p_wa_id;
  exception when others then
    raise warning 'doc_save failed: %', sqlerrm; names := null; expd := null; warn := false;
  end;
  if names is null then
    select string_agg(left(trim(x), 60), ', ') into names from jsonb_array_elements_text(case when jsonb_typeof(p_res->'names') = 'array' then p_res->'names' else '[]'::jsonb end) x where trim(x) <> '';
  end if;
  line := 'Document received (AI read): ' || dt || ' | name: ' || coalesce(names, 'not readable') || coalesce(' | expires ' || expd, '')
          || case when warn then ' | WARNING: passport expires in less than 6 months!' else '' end;
  insert into public.lead_notes(lead_id, text, created_by) values (lid, line, null);
  insert into public.activity_log(user_id, action, lead_id, lead_name, detail) values (null, 'media_ai', lid, nm, 'document: ' || dt || ' ' || coalesce(names,'?') || mark);
  r := public.wa_apply_stage(lid, p_wa_id, 'document_received', 'Document Received', 'ai_vision_doc', 'med', 'Document received: ' || dt || coalesce(' - ' || names, '') || case when warn then ' (expires soon!)' else '' end, 'vision');
  -- the file was waiting as "needs review" only because nobody knew what it was: clear that flag now
  perform set_config('app.restoring','1',true);
  update public.leads set data = (data - 'reviewWhy' - 'reviewMsg' - 'reviewAt') || jsonb_build_object('review', false)
   where id = lid and coalesce(data->>'review','false') = 'true' and data->>'reviewMsg' = p_wa_id;
  perform set_config('app.restoring','',true);
  return 'document:' || r;
end $$;
revoke all on function public.wa_media_result(text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_media_result(text,jsonb) to service_role;
