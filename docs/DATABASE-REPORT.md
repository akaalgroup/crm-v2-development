# DATABASE-REPORT

**Basis:** all 25 SQL files executed in the order below on a clean Postgres 16 with a Supabase-like stub (auth schema, roles). First run: no error. Second run: only 1 harmless error (`supabase-setup.sql` re-adding `leads` to the realtime publication) → the set is **idempotent except that line**. Production may differ: see "Live checks".

## 1. Run order that works (verified)
`supabase-setup → storage-setup → add-users → alerts-setup → code-setup → whatsapp-setup → chat-setup → vault-setup → presence-setup → holidays-setup → board-setup → voice-setup → autostage-setup → followup-setup → docs-setup → notify-setup → agency-modules-setup → register-setup → ai-intent-setup → receipts-setup → whatsapp-rich-setup → vercel/whatsapp-calls-setup → vercel/zadarma_setup → vercel/zadarma-calls-setup → realtime-fix`
Result on test DB: 23 tables, 71 public functions, 15 triggers, 13 tables in the realtime publication.
The order is only written in README/UPDATE-STEPS prose; nothing enforces it (see D1).

## 2. Tables, RLS and policies (as created by the SQL files)
RLS is **enabled on all 23 tables**; `anon` has **no** table privileges. "—" means no policy: only `SECURITY DEFINER` functions or `service_role` can touch the table (intended for internal tables).

| Table | Defined in | RLS | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|---|---|
| activity_log | alerts-setup.sql | on | is_active() | (is_active() AND ((user_id IS NULL) OR (user_id = auth.uid()))) | — | — |
| ai_log | autostage-setup.sql | on | — | — | — | — |
| call_logs | vercel/zadarma_setup.sql | on | is_active() | — | — | — |
| crm_settings | autostage-setup.sql | on | — | — | — | — |
| holidays | holidays-setup.sql | on | is_active() | (is_active() AND (is_admin() OR ((user_id = auth.uid()) AND (kind <> 'holiday'::text)))) | — | (is_admin() OR ((created_by = auth.uid()) AND (user_id = auth.uid()))) |
| lead_documents | docs-setup.sql | on | is_active() | is_active() | is_active() | is_active() |
| lead_finance | supabase-setup.sql | on | is_admin() | is_admin() | is_admin() | is_admin() |
| lead_notes | supabase-setup.sql | on | is_active() | is_active() | — | is_admin() |
| leads | supabase-setup.sql | on | is_active() | is_active() | is_active() | is_admin() |
| notifications | alerts-setup.sql | on | (user_id = auth.uid()) | — | (user_id = auth.uid()) | — |
| payment_receipts | receipts-setup.sql | on | is_active() | — | is_active() | is_admin() |
| presence | presence-setup.sql | on | is_active() | — | — | — |
| profiles | supabase-setup.sql | on | (is_active() OR (id = auth.uid())) | — | is_admin() | — |
| quick_replies | chat-setup.sql | on | is_active() ; is_admin() | is_admin() | is_admin() | is_admin() |
| recycle_bin | alerts-setup.sql | on | is_admin() | — | — | is_admin() |
| team_messages | chat-setup.sql | on | (is_active() AND ((to_user IS NULL) OR (to_user = auth.uid()) OR (sender = auth.uid()))) | (is_active() AND (sender = auth.uid())) | — | is_admin() |
| ticket_register | register-setup.sql | on | is_active() | is_active() | is_active() | is_admin() |
| vault_items | vault-setup.sql | on | is_active() | is_active() | (is_admin() OR (created_by = auth.uid())) | (is_admin() OR (created_by = auth.uid())) |
| voice_tr | voice-setup.sql | on | is_active() | — | — | — |
| wa_backfill | autostage-setup.sql | on | — | — | — | — |
| wa_inbox | whatsapp-setup.sql | on | — | — | — | — |
| whatsapp_calls | vercel/whatsapp-calls-setup.sql | on | (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND p.active))) | — | — | — |
| work_time | presence-setup.sql | on | (is_admin() OR (user_id = auth.uid())) | — | — | — |

`is_active()` = logged in AND `profiles.active`. `is_admin()` = active AND role `admin`. Roles are only `admin` / `staff` (`profiles.role` check constraint, `supabase-setup.sql:11`).
Other policies worth knowing: `lead_finance` → `finance admin all` = `is_admin()` (correct); `vault_items` update/delete = admin or creator; `team_messages` read = active AND (broadcast OR addressed to me OR sent by me) – private chats are private from other staff, but **not** from a database admin/service role.

## 3. Findings
| ID | Sev | Finding | Where | Status |
|---|---|---|---|---|
| D1 | High | No migration ledger/ordering; 6 functions redefined in several files (`wa_ingest` ← whatsapp-setup + autostage; `zd_event` ← zadarma_setup + zadarma-calls; also `zd_record`, `track_note`, `track_row`, `crm_health`). Running an old file after a new one silently downgrades logic. | `*.sql` | CONFIRMED |
| D2 | High | `ticket_register` read/insert/update = any active staff, including `pur_price`, `consolidator`; no column privacy. | `register-setup.sql:30-48` | CONFIRMED |
| D3 | High | `lead_documents` (passport no., DOB, expiry): read/update/**delete** by any active staff; plain text; no audit trail. | `docs-setup.sql:14-27, 51-55` | CONFIRMED |
| D4 | Medium | `payment_receipts` read/update by any active staff (amount, bank can be edited by hand); delete admin. Decide if staff should edit amounts. | `receipts-setup.sql:56-58` | CONFIRMED |
| D5 | Medium | Phone matching by `right(…,10)` in 4 functions; threshold `>= 6` digits; non-unique; no E.164 column on `leads` (phone lives in `leads.data->>'phone'` JSON). | `whatsapp-setup.sql:21`, `autostage-setup.sql`, `zadarma_setup.sql:80`, `zadarma-calls-setup.sql:46` | CONFIRMED |
| D6 | Medium | `leads.data` is one JSONB blob: no constraints, no types, status/stage/phone/flags all inside; `leads update` allows any active staff to overwrite any key (incl. assignment, closed). Auditing relies on triggers `track_row/track_note`. | `supabase-setup.sql:175` | CONFIRMED |
| D7 | Medium | Direct writes to `auth.users` / `auth.identities` | `add-users.sql:15,23,38` | CONFIRMED |
| D8 | Low–Med | `anon` may execute some definer helpers (`pr_bank`, `is_active`, `is_admin`, trigger functions). Revoke from `public, anon` where not needed. | `receipts-setup.sql:110` and others | CONFIRMED |
| D9 | Medium | `lead_notes` doubles as WhatsApp message store, call log lines, internal notes and media metadata (text, media, `raw_payload`, reactions). Unbounded growth, loaded fully by the browser (N9). No partition/archive/retention. | `autostage-setup.sql`, `whatsapp-rich-setup.sql` | CONFIRMED |
| D10 | Low | Index coverage is decent (33 `create index`, `leads_phone10_idx`, `call_logs_phone_idx`). Missing candidates (to be checked with `EXPLAIN` on production): `lead_notes (lead_id, created_at desc)`, `ticket_register (issued_at desc)`, `payment_receipts (status, created_at)`. | `*.sql` | POSSIBLE |
| D11 | Low | No retention policy: `activity_log`, `ai_log`, `wa_inbox`, `call_logs`, `voice_tr` grow forever; passport data has a "delete when finished" comment but no automatic purge (GDPR storage limitation). | `docs-setup.sql` header | CONFIRMED |
| D12 | Low | `activity_log` read policy is order-dependent: `alerts-setup.sql` = admin only, `agency-modules-setup.sql` replaces it with staff-readable. Final = staff read. | `agency-modules-setup.sql:16` | CONFIRMED |
| D13 | Low | `supabase-setup.sql` is not re-runnable (publication error) – blocks "run everything again" disaster-recovery scripts. | `supabase-setup.sql:201` | CONFIRMED |

## 4. Storage
- One private bucket `screenshots` (`storage-setup.sql:2`). Policies: read = `is_active()`, insert = `is_active()`, delete = `is_admin()`. No `file_size_limit` / `allowed_mime_types` on the bucket (**Low–Medium**: staff or a compromised account can upload any type/size).
- Folder layout inside the bucket: `wa/in/…` (client media), screenshots, passport images – all readable by every active staff member (no per-lead or per-role scoping) → D3.
- Frontend reads through signed URLs (`signImgs`, `index.html:980`, `sb:` path prefix) – good; signed-URL lifetime not reviewed (LIVE TEST).
- Edge Functions write with the service-role key (bypass RLS) – expected.

## 5. Realtime
13 tables published (`profiles, leads, lead_notes, lead_finance, notifications, recycle_bin, team_messages, presence, lead_documents, ticket_register, payment_receipts, whatsapp_calls, call_logs`). Realtime honours RLS. `lead_finance` is published but admin-only RLS, fine. `vault_items`, `holidays`, `activity_log` not published (they poll).

## 6. Live checks to run on production (read-only, no data returned)
```sql
-- A. tables without RLS (expect 0 rows)
select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r' and not c.relrowsecurity;
-- B. policies
select tablename, policyname, cmd, roles, qual, with_check from pg_policies where schemaname in ('public','storage') order by 1,2;
-- C. anon privileges (expect no tables; list only needed functions)
select table_name, privilege_type from information_schema.role_table_grants where grantee='anon' and table_schema='public';
select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and has_function_privilege('anon',p.oid,'execute');
-- D. functions without pinned search_path
select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%');
-- E. which optional functions exist (shows which SQL files were run)
select proname from pg_proc where proname in ('wa_ingest','wa_react','zd_event','zd_wa_plan','pr_record','doc_save','followup_run','wa_ai_intent_ctx');
```
