# FEATURE-MAP (feature → source files)

`IH` = `index.html`. Line numbers are from the current file (Version 11). Edge = `*.ts` Supabase Edge Function; Vercel = `vercel/api/*.js`.

| Feature | Frontend (IH) | Database (SQL) | Backend |
|---|---|---|---|
| Login, roles, approval, idle logout | login block ~2943-2960, `idleChk:1200`, `bye:2944` | `supabase-setup.sql` (`profiles`, `handle_new_user`, `is_active`, `is_admin`) | Supabase Auth |
| Team / users / passwords | `teamR:1578`, Team page | `add-users.sql` (`create_staff`, `set_staff_password`), `code-setup.sql` (U01 codes) | – |
| Dashboard & KPI, performance cards | `pfR:1213`, stats around 1771-1772 | – (computed in browser from leads/notes) | – |
| Leads & pipeline (board, stages, assign) | `render:1027`, `boardR:1782`, `loadLeads:1545`, `fetchAll:1540` | `supabase-setup.sql` (`leads`), `board-setup.sql` (`crm_settings`), `autostage-setup.sql` | – |
| Lead notes / timeline | `loadNotes:1546` | `lead_notes` (supabase-setup, autostage, whatsapp-rich-setup) | – |
| Cost / profit (admin) | `loadFin:1563`, `finBlock:1573` | `lead_finance` (supabase-setup) | – |
| Team chat, quick replies | `tcR:1428` | `chat-setup.sql` (`team_messages`, `quick_replies`, `crm_health`) | – |
| Notifications / alerts | `loadNotif:1595`, `notifR:1602` | `alerts-setup.sql`, `notify-setup.sql` | – |
| Activity log (shared/admin) | log page | `alerts-setup.sql`, `agency-modules-setup.sql` (`activity_log`, `track_row`, `track_note`) | – |
| Recycle bin | `binR:1615` | `alerts-setup.sql` (`recycle_bin`, `lead_before_delete`) | – |
| Daily ticket register + void workflow + alarms 23:50/23:55 | `regLoad:2522`, `regR:2618`, alarms in register block | `register-setup.sql` (`ticket_register`) | – |
| Payment receipts & verification | `prLoad:2656` | `receipts-setup.sql` (`payment_receipts`, `pr_bank`, `pr_settings_*`, `pr_reclassify`) | `crm-tools.ts` (AI reads receipt) |
| Passport / documents + 6-month expiry | `loadDocs:1906`, docs UI | `docs-setup.sql` (`lead_documents`, `doc_save`, `docs_refresh_warnings`) | `crm-tools.ts` (`PASSPORT_PROMPT`) |
| Vault | `vaultR:1457` | `vault-setup.sql` (`vault_items`) | – |
| Work hours, presence | `workR:1183`, clock `:1097` | `presence-setup.sql` (`presence`, `work_time`, `work_offline`) | – |
| Holidays & leave | `holR:1227` | `holidays-setup.sql` | – |
| WhatsApp inbox & rich chat (media, voice notes, reactions, quotes, templates) | `sendWa:2870`, `qWa:1777`, `signImgs:980`, composer / emoji / recorder functions | `whatsapp-setup.sql`, `autostage-setup.sql` (`wa_ingest`, `wa_inbox`), `whatsapp-rich-setup.sql` (`wa_set_meta`, `wa_react`) | Edge `whatsapp-webhook.ts` (in), `whatsapp-send.ts` (out), `wa-template-send.ts` (templates) |
| WhatsApp Cloud calling (voice) | `whatsapp-call-widget.js`, `IH:878, 2941, 2948` | `vercel/whatsapp-calls-setup.sql` (`whatsapp_calls`) | Vercel `whatsapp-actions.js`, `whatsapp-webhook.js` (Meta only) |
| Zadarma calls → CRM | `zdLoad:2714`, `zdCard:2716`, badges "New Call Lead" | `vercel/zadarma_setup.sql`, `vercel/zadarma-calls-setup.sql` (`call_logs`, `zd_event`, `zd_wa_plan`, `zd_wa_result`, `zd_wa_status`, `zd_summary`, `zd_record`) | Vercel `zadarma-webhook.js` (+ shim `webhooks/zadarma.js`), `zadarma-actions.js`, `_zd.js` |
| Auto WhatsApp template after call | tags in lead badges | `zd_wa_plan/result/status` | Vercel `sendTemplate` → Edge `wa-template-send.ts` |
| AI call summary | `.zsum` in `zdCard` | `zd_summary` | Vercel `summarize` (STT + Claude) |
| AI transcription of client voice notes | voice note UI | `voice-setup.sql` (`voice_tr`) | Edge `voice-transcribe.ts` (OpenAI) |
| AI intent classification | intent tag on lead | `ai-intent-setup.sql`, `autostage-setup.sql` (`ai_log`, `wa_backfill`) | Edge `crm-ai.ts` (Claude) |
| AI follow-up after quote (24 h) | follow-up banner, `IH:1892` | `followup-setup.sql` (`followup_run`, `followup_need_draft`) | Edge `crm-followup.ts` (cron hourly) |
| GDS / PNR quote formatter, OCR | PNR tools | – | Edge `crm-tools.ts` |
| Themes / settings / dismissible info boxes | theme bootstrap `IH:12`, `dsx/dismissBox` | – (localStorage `ag_theme`, `ag_dis`) | – |
| Realtime updates | `subscribe:1622` | `realtime-fix.sql`, `supabase-setup.sql:201` | Supabase Realtime |

## Orphans / duplicates
- `index-with-chat-search.html` – old backup, not referenced by any file.
- `whatsapp-call-widget.js` exists twice (root, `vercel/`), identical.
- Two WhatsApp inbound webhooks (Edge DualHook vs Vercel Meta) and two WhatsApp send paths (`whatsapp-send.ts` vs `whatsapp-actions.js`).
- Duplicated helpers: `claims()` ×3 + `userIdOf()` in Edge; `ai()` in `crm-ai.ts` and `crm-tools.ts` (+ separate Claude calls in `crm-followup.ts` and `zadarma-webhook.js`); CORS block ×5; JS `dkey` defined twice (`IH:937`, `:1839`).
- Tightly coupled: all 490 functions share one IIFE scope and global mutable state (`leads`, `notesAll`, `profile`, `me`, `coll`…); every module calls `render()`/`loadX()` directly; no module boundaries or events.
