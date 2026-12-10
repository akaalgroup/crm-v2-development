-- Turns on live updates for all CRM tables. Safe to run again.
do $$
declare t text;
begin
  foreach t in array array['leads','lead_notes','lead_finance','profiles','notifications','recycle_bin'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;   -- already on
              when undefined_table then null;    -- table not created yet
    end;
  end loop;
end $$;

select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;
