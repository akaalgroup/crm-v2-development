-- WhatsApp RICH CHAT: quoted replies, reactions, message type, raw payload. Run once in Supabase -> SQL Editor. Safe to run again.
-- (Photos / PDFs / voice notes / ticks / edits already work: autostage-setup.sql. Nothing of that is changed here.)
alter table public.lead_notes add column if not exists msg_type    text;    -- WhatsApp message.type: text, image, video, sticker, contacts, interactive, ... (also "template")
alter table public.lead_notes add column if not exists reply_to    text;    -- wa_id of the message this one answers (WhatsApp context.id)
alter table public.lead_notes add column if not exists quote_text  text;    -- short copy of that message (shown if the original is not loaded)
alter table public.lead_notes add column if not exists reactions   jsonb;   -- {"in":"👍","out":"❤️"}  one emoji per side, like WhatsApp
alter table public.lead_notes add column if not exists raw_payload jsonb;   -- the original WhatsApp message JSON (not text/photo/voice) for inspection, e.g. unsupported types

-- set after the message was saved (webhook for incoming, whatsapp-send for outgoing)
create or replace function public.wa_set_meta(p_wa_id text, p_type text, p_reply_to text default null, p_raw jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare q text;
begin
  if coalesce(p_reply_to,'') <> '' then
    select left(regexp_replace(regexp_replace(coalesce(text,''), '^WhatsApp . ', ''), '\s+', ' ', 'g'), 140) into q
      from public.lead_notes where wa_id = p_reply_to limit 1;
  end if;
  update public.lead_notes
     set msg_type = coalesce(nullif(p_type,''), msg_type), reply_to = coalesce(nullif(p_reply_to,''), reply_to), quote_text = coalesce(q, quote_text),
         raw_payload = coalesce(p_raw, raw_payload)
   where wa_id = p_wa_id;
end $$;
revoke all on function public.wa_set_meta(text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.wa_set_meta(text,text,text,jsonb) to service_role;

-- an emoji reaction on a message (p_dir 'in' = client reacted, 'out' = we reacted). Empty emoji removes it.
create or replace function public.wa_react(p_target text, p_dir text, p_emoji text) returns text
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_dir not in ('in','out') or coalesce(p_target,'') = '' then return 'bad'; end if;
  update public.lead_notes
     set reactions = case when coalesce(p_emoji,'') = '' then nullif(coalesce(reactions,'{}'::jsonb) - p_dir, '{}'::jsonb)
                          else coalesce(reactions,'{}'::jsonb) || jsonb_build_object(p_dir, left(p_emoji, 16)) end
   where wa_id = p_target;
  get diagnostics n = row_count;
  return case when n > 0 then 'ok' else 'not found' end;
end $$;
revoke all on function public.wa_react(text,text,text) from public, anon, authenticated;
grant execute on function public.wa_react(text,text,text) to service_role;
