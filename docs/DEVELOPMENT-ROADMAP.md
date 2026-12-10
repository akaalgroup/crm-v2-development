# DEVELOPMENT-ROADMAP (proposal – nothing applied)

Principles: no rebuild; one small, reversible change at a time; every phase ends with tests + report + your approval; production DB only changed by numbered migrations you approve.

| Phase | Goal | Items (finding IDs) | Risk | Effort |
|---|---|---|---|---|
| **0 Safety net** | Be able to undo anything | Production backup + schema dump; Git tag `v11-stable`; `tests/` with the SQL-chain test used in this audit, role tests (admin vs staff via REST), Playwright smoke test; `migrations/` folder + `schema_migrations` table; keep a staging Supabase project (free) | none | 1-2 days |
| **1 Verify live** | Turn POSSIBLE into CONFIRMED | Run `DATABASE-REPORT §6` queries; check "Verify JWT"; confirm DualHook URL form; rotate DualHook key (S18) | none (read-only) | 0.5 day |
| **2 Security quick wins** | Close High items cheaply | S3 return 5xx + `webhook_events` retry table; S4 `auth.getUser` in every function; S5 headers in `vercel.json`; S6 stop payload logging; S7 header-only keys; S13/D8 revoke anon; S14 bucket limits; S2 delete = admin only + `doc_access_log` | low-medium | 3-4 days |
| **3 Permissions model** | Fix S1/S2/S10/D4 | Decide: staff may see purchase price? (need your answer). Then admin-only view/columns for `pur_price`, `consolidator`, profit; passport: staff read allowed only for assigned leads; vault visibility per item | medium (UI + RLS) | 4-5 days |
| **4 Data integrity** | D1, D5, D6 | `phone_e164` column + exact-match function used by WhatsApp and Zadarma; migrate redefined functions into one canonical file each; JSONB validation for critical `leads.data` keys | medium | 4-6 days |
| **5 Reliability** | Zadarma/WhatsApp | recording poller (cron, retries `recordLink` for calls with no URL after N min); template send retry; AI summary job queue (`ai_jobs`); central `system_errors` table + admin screen replacing 117 silent catches | medium | 4-5 days |
| **6 Performance** | N9, D9, D10 | Load last N days/leads first, notes per lead on open; narrower `select`; throttle `pollNow`; `lead_notes` archive/retention; add indexes proven by `EXPLAIN` | medium | 4-6 days |
| **7 AI cost** | | per-day cap + `ai_usage` table; skip classification for trivial messages ("ok", emojis); cache by `wa_id`; shorter prompts; Groq/Whisper-turbo for STT; only OCR new documents; keep Haiku default; cost shown to admin | low | 2-3 days |
| **8 Modularity** | maintainability | Split `index.html` into `css/` + `js/` ES modules **without a build step** (Vercel serves static files): start with pure helpers (`esc`, dates, `waFmt`), then data layer, then pages; remove duplicate `dkey` etc.; shared Edge `_shared/` helpers (`auth`, `cors`, `ai`) | medium-high; do page by page with regression tests | 2-3 weeks |
| **9 UX / a11y / mobile** | N14 | ARIA labels, focus order in dialogs, reduced-motion, 44 px targets, real-phone test matrix; clearer errors | low | 3-5 days |
| **10 Auth** | S8, S12 | Create users via Admin API in an Edge Function; revoke sessions on password change; MFA for admins | medium | 2-3 days |

## Decisions I need from you before Phase 2/3
1. Should **staff** see ticket **purchase price / profit** in the register? (Yes / No / only own tickets)
2. Passport data: staff only for **assigned** clients? Delete by admin only?
3. Vault: all staff read, or admin + owner only?
4. OK to create a **staging** Supabase project and a Git branch for testing?
5. Is `whatsapp-call-widget.js` (Meta calling) used at all, since you use DualHook?

## Per-phase report template (will be delivered every time)
Files changed · Features affected · Bugs fixed · Security improvements · Tests performed + results · Migrations required · Deployment steps · Remaining risks.
