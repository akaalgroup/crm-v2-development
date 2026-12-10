-- Private storage for screenshots. Run once in Supabase -> SQL Editor.
insert into storage.buckets (id, name, public) values ('screenshots', 'screenshots', false)
on conflict (id) do nothing;

drop policy if exists "shots read"   on storage.objects;
drop policy if exists "shots insert" on storage.objects;
drop policy if exists "shots delete" on storage.objects;
create policy "shots read"   on storage.objects for select to authenticated
  using (bucket_id = 'screenshots' and public.is_active());
create policy "shots insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'screenshots' and public.is_active());
create policy "shots delete" on storage.objects for delete to authenticated
  using (bucket_id = 'screenshots' and public.is_admin());
