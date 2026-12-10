-- AKAAL GROUP: AI intent tag for every incoming WhatsApp text (Air Suvidha / refund / date change / name-SSR / visa / package / new booking).
-- Run in Supabase -> SQL Editor AFTER autostage-setup.sql. Safe to re-run. It only adds a TAG (lead data "aiIntent"); it never moves a stage.

create or replace function public.wa_ai_intent_ctx(p_wa_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select lead_id, body, direction into r from public.wa_inbox where wa_id = p_wa_id;
  if r.lead_id is null or r.direction is distinct from 'in' then return null; end if;
  return jsonb_build_object('lead', r.lead_id, 'text', r.body,
    'history', (select coalesce(jsonb_agg(x.text order by x.at desc), '[]'::jsonb)
                from (select text, created_at as at from public.lead_notes where lead_id = r.lead_id order by created_at desc limit 6) x));
end $$;
revoke all on function public.wa_ai_intent_ctx(text) from public, anon, authenticated;
grant execute on function public.wa_ai_intent_ctx(text) to service_role;

create or replace function public.wa_ai_intent_set(p_wa_id text, p_cat text, p_conf numeric, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  select lead_id into lid from public.wa_inbox where wa_id = p_wa_id;
  if lid is null then return 'no lead'; end if;
  if p_cat not in ('air_suvidha_e_arrival','refund_request','date_reissue_change','name_ssr_request','visa_evisa_request','tour_package_inquiry','new_booking_inquiry') then return 'ignored'; end if;  -- general_other never overwrites an earlier tag
  if coalesce(p_conf,0) <= 0.6 then return 'low confidence'; end if;
  update public.leads set data = data
      || jsonb_build_object('aiIntent', jsonb_build_object('cat', p_cat, 'conf', p_conf, 'reason', left(coalesce(p_reason,''),160), 'at', (extract(epoch from now())*1000)::bigint))
      || jsonb_build_object('aiReq', coalesce(data->'aiReq', '{}'::jsonb) || jsonb_build_object(p_cat, jsonb_build_object('conf', p_conf, 'at', (extract(epoch from now())*1000)::bigint)))   -- every kind keeps its own open request (Air Suvidha AND Visa can be open at once)
    where id = lid;
  return 'tagged';
end $$;
revoke all on function public.wa_ai_intent_set(text,text,numeric,text) from public, anon, authenticated;
grant execute on function public.wa_ai_intent_set(text,text,numeric,text) to service_role;
