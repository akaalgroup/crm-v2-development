-- Lets the ADMIN create staff accounts and reset passwords from inside the CRM (Team page).
-- Run this once in Supabase -> SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.create_staff(p_email text, p_password text, p_name text, p_role text default 'staff')
returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare uid uuid := gen_random_uuid(); em text := lower(trim(p_email));
begin
  if not public.is_admin() then raise exception 'Only an admin can create users'; end if;
  if em is null or em = '' or length(coalesce(p_password,'')) < 8 then raise exception 'Email and a password of at least 8 characters are required'; end if;
  if p_role not in ('admin','staff') then raise exception 'Bad role'; end if;
  if exists (select 1 from auth.users where lower(email) = em) then raise exception 'This email already exists'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
    crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(),
    '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true),
    'email', now(), now(), now());

  insert into public.profiles (id, full_name, email, role, active) values (uid, p_name, em, p_role, true)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, active = true, email = excluded.email;
  return uid;
end $$;

create or replace function public.set_staff_password(p_id uuid, p_password text)
returns void
language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change passwords'; end if;
  if length(coalesce(p_password,'')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_id;
end $$;

revoke all on function public.create_staff(text,text,text,text) from public, anon;
revoke all on function public.set_staff_password(uuid,text) from public, anon;
grant execute on function public.create_staff(text,text,text,text) to authenticated;
grant execute on function public.set_staff_password(uuid,text) to authenticated;
