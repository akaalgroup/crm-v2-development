-- AKAAL CRM: team-wide board / stage settings (admin edits, everybody sees). Safe to run again.
create table if not exists public.crm_settings (key text primary key, value text not null);
alter table public.crm_settings enable row level security;
revoke all on public.crm_settings from anon, authenticated;

create or replace function public.crm_cfg_get() returns text
language sql security definer set search_path = public as $$
  select value from public.crm_settings where key = 'board_cfg' and auth.uid() is not null
$$;

create or replace function public.crm_cfg_set(p_val text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change the board settings'; end if;
  if p_val is null or length(p_val) > 20000 then raise exception 'Settings too long'; end if;
  perform p_val::jsonb;                                   -- must be valid JSON
  insert into public.crm_settings(key, value) values ('board_cfg', p_val)
  on conflict (key) do update set value = excluded.value;
end $$;

revoke all on function public.crm_cfg_get() from public, anon;
revoke all on function public.crm_cfg_set(text) from public, anon;
grant execute on function public.crm_cfg_get() to authenticated;
grant execute on function public.crm_cfg_set(text) to authenticated;
