-- Gives every user a short unique code (U01, U02 ...). Admin can change it in the Team page.
alter table public.profiles add column if not exists code text;
create unique index if not exists profiles_code_uq on public.profiles (upper(code)) where code is not null and code <> '';

create or replace function public.profiles_set_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.code is null or new.code = '' then
    select coalesce(max(substr(code, 2)::int), 0) + 1 into n from public.profiles where code ~ '^U[0-9]+$';
    new.code := 'U' || lpad(n::text, 2, '0');
  end if;
  new.code := upper(new.code);
  return new;
end $$;
drop trigger if exists profiles_code on public.profiles;
create trigger profiles_code before insert on public.profiles for each row execute function public.profiles_set_code();

-- give a code to everyone who has none yet
do $$ declare r record; n int; begin
  for r in select id from public.profiles where code is null or code = '' order by full_name, email loop
    select coalesce(max(substr(code, 2)::int), 0) + 1 into n from public.profiles where code ~ '^U[0-9]+$';
    update public.profiles set code = 'U' || lpad(n::text, 2, '0') where id = r.id;
  end loop;
end $$;

-- how to check that assigning works (run these two if a user gets no notification):
--   select data->>'name', data->>'assignee', data->>'assigneeId' from public.leads order by updated_at desc limit 5;
--   select user_id, message, is_read, created_at from public.notifications order by created_at desc limit 5;
