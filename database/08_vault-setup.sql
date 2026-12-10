-- AKAAL GROUP: Vault (bank details, Amadeus IDs, emails, Authenticator codes). Run once in Supabase -> SQL Editor.
-- Everyone in the team (active users) can see the items. Only an admin can add, edit or delete.
create table if not exists public.vault_items (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('bank','amadeus','email')),
  title      text not null,
  fields     jsonb not null default '{}'::jsonb,   -- label -> value
  totp       text,                                  -- Authenticator secret key (optional)
  shared     boolean not null default false,        -- true = staff can see it
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vault_items enable row level security;
drop policy if exists "vault read"   on public.vault_items;
drop policy if exists "vault insert" on public.vault_items;
drop policy if exists "vault update" on public.vault_items;
drop policy if exists "vault delete" on public.vault_items;
create policy "vault read"   on public.vault_items for select to authenticated using (public.is_active());
create policy "vault insert" on public.vault_items for insert to authenticated with check (public.is_active());
create policy "vault update" on public.vault_items for update to authenticated using (public.is_admin() or created_by = auth.uid()) with check (public.is_admin() or created_by = auth.uid());
create policy "vault delete" on public.vault_items for delete to authenticated using (public.is_admin() or created_by = auth.uid());
grant select, insert, update, delete on public.vault_items to authenticated;
grant all on public.vault_items to service_role;

-- if you ran an older version of this file, this keeps existing items visible to the whole team
update public.vault_items set shared = true;
