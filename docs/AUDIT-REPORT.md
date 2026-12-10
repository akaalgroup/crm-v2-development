# AKAAL GROUP CRM – Technical Audit Report

**Date:** 10 Dec 2026 · **Mode:** read-only (no production code changed, no SQL run against production)
**Scope reviewed:** `index.html` (2,966 lines, 635 KB), `whatsapp-call-widget.js`, 25 SQL files (22 in root + 3 in `vercel/`), 7 Supabase Edge Functions (`*.ts`), 6 Vercel functions + 2 helpers, `vercel.json`, `package.json`, README / UPDATE-STEPS.
**Method:** static source reading + grep; all 25 SQL files executed in order on a throw-away Postgres 16 (twice, to test idempotence) to inspect real RLS state, grants and function permissions. **Live Supabase / Vercel / Zadarma / DualHook were NOT inspected**, so anything depending on dashboard settings is marked *Needs live test*.

> Note: you mentioned 26 SQL files; the folder contains **25**. Please check whether one SQL file exists only in your GitHub/Supabase and not in this folder.

## Severity legend & evidence labels
- **Critical** – data breach or total loss possible now. **High** – serious exposure or data-loss path. **Medium** – real weakness, needs planned fix. **Low** – hygiene.
- **CONFIRMED** = seen in source. **POSSIBLE** = plausible from source, not provable statically. **LIVE TEST** = depends on a dashboard setting or runtime.

## Executive summary
No Critical issue was found. The foundation is sound: all 23 tables have RLS enabled, `anon` has no table grants, every `SECURITY DEFINER` function pins `search_path`, secrets are not in the frontend, webhooks are key/signature-protected.
The main risks are (1) **staff can see purchase price/profit and passport data**, (2) **webhooks answer "OK" even when saving failed, so events can be lost silently**, (3) **Edge Functions trust a JWT they decode but do not verify** (safe only if "Verify JWT" is ON), (4) **no tests, no migrations, no security headers**, (5) **the browser downloads every lead and every note at login**, which will degrade as WhatsApp history grows.

## Verification of the 8 previous-review items
| # | Item | Verdict | Severity | Evidence |
|---|---|---|---|---|
| 1 | Staff access to ticket purchase prices | **CONFIRMED** | High | `register-setup.sql:30-32` (`price`, `pur_price`, `consolidator`), policy `"reg read"` line 45 = `is_active()` (no admin check); UI `index.html:2522 regLoad` does `select("*")`, `:2595 regProfit`, `:2616` purchase-price input, `:2627` CSV export, all visible to staff. Contradicts `supabase-setup.sql:3` ("staff: no cost/profit access"). `lead_finance` IS protected (`finance admin all`). |
| 2 | Excessive staff access to passport documents | **CONFIRMED** | High | `docs-setup.sql:51-54` – read/insert/update/**delete** all `is_active()`; plain-text `passport_number`, `date_of_birth` (lines 14-27). Storage `storage-setup.sql:8-9` – any active staff can read every file in bucket `screenshots`, which also holds passport photos and WhatsApp media. No access log. |
| 3 | Phone matching on last 10 digits | **CONFIRMED** | Medium | `whatsapp-setup.sql:21-60` and `autostage-setup.sql` (`wa_ingest`), `vercel/zadarma_setup.sql:80-88`, `vercel/zadarma-calls-setup.sql:46-47` (`zd_event`). Guard is only `length(k) >= 6`. Risks: different countries sharing the same last 10 digits, 6-9 digit numbers matching wrongly, several leads with one phone (newest open lead wins). Index exists (`autostage-setup.sql leads_phone10_idx`). |
| 4 | Webhooks returning success after processing failure | **CONFIRMED** | High | `vercel/api/zadarma-webhook.js:122-123`: `catch → console.error`, then `return 200 'ok'` ("always 200 so Zadarma does not retry"); a failed `zd_event` is only logged (line ~108). `whatsapp-webhook.ts` ~line 349: `wa_ingest` error → `continue`, final reply line 404 `{ok:true,saved}` with HTTP 200 → provider never retries, message lost. No dead-letter table. (Duplicates ARE handled: `wa_inbox.wa_id` primary key, `call_logs.pbx_call_id unique`.) |
| 5 | Recording-ready events missed | **PARTIALLY PRESENT** | Medium | Recording link is created only when `NOTIFY_RECORD` arrives (`zadarma-webhook.js:113`). If `recordLink` answers "no recording yet" it only logs; no retry/backfill job; AI summary runs only on that same path. Mitigation exists: chat card "Load recording" calls `zadarma-actions.js recordLink` manually. Function time limit (60 s) can also cut the summary (LIVE TEST). |
| 6 | Missing WhatsApp calling widget | **NOT PRESENT (file exists)** | Low | `whatsapp-call-widget.js` exists (root and `vercel/` copies are byte-identical), loaded at `index.html:878`, initialised at `:2948`, click handler `:2941`. Caveats: it needs Meta Cloud API calling + `/api/whatsapp-actions`; you use DualHook, so it is probably inactive (LIVE TEST). **My test ZIP omitted this file** (harmless 404, will be fixed when ZIP is rebuilt). |
| 7 | Vercel route / directory inconsistencies | **PARTIALLY PRESENT** | Low–Medium | Two URLs for one handler (`api/zadarma-webhook.js` and shim `api/webhooks/zadarma.js`), both listed in `vercel.json`. Repo folder `vercel/` is a *source* layout; deployed layout must be repo root (`api/`, `package.json`, `vercel.json`) – easy to mis-upload (it happened twice). Two WhatsApp webhooks exist in parallel: Edge `whatsapp-webhook.ts` (DualHook) and Vercel `whatsapp-webhook.js` (Meta Cloud). Production URL hard-coded in `index.html:877`, `_zd.js` `ORIGINS`. |
| 8 | Direct insertion into Supabase Auth internal tables | **CONFIRMED** | Medium | `add-users.sql:15` `insert into auth.users`, `:23` `insert into auth.identities`, `:38` `update auth.users set encrypted_password`. Function is admin-gated (`is_admin()`, line 10/36) but depends on GoTrue internal schema that Supabase can change; password change does not revoke existing sessions. |

## Additional findings (new)
| ID | Finding | Sev | Status |
|---|---|---|---|
| N1 | Edge Functions decode the JWT without verifying its signature: `crm-followup.ts claims()` (grants *service_role* behaviour: runs `followup_run` for all leads), `crm-tools.ts claims()`, `whatsapp-send.ts userIdOf()`. Safe only while "Verify JWT" is ON in the dashboard (code comments say so). | High until verified | POSSIBLE / **LIVE TEST** |
| N2 | No security headers: `vercel.json` has no `headers` (CSP, X-Frame-Options, Referrer-Policy, HSTS). Combined with 89 `innerHTML` sites and session tokens in localStorage (`persistSession:true`, `index.html:2959`), one XSS = session theft. | Medium | CONFIRMED |
| N3 | PII in logs: `whatsapp-webhook.ts:297` `console.log("payload", raw.slice(0,1500))` writes client phone numbers and message text to Supabase logs. | Medium | CONFIRMED |
| N4 | Webhook secret accepted in URL query (`?key=` / last path segment) in `whatsapp-webhook.ts` – ends up in provider and proxy logs. Header (`x-webhook-key`) is also supported. | Medium | CONFIRMED |
| N5 | Duplicate JS function `dkey` at `index.html:937` (zero-padded `YYYY-MM-DD`) and `:1839` (not padded, month 0-based). The later wins, so `:940 $("pd").value=dkey(d)` for the date input gets a wrong/invalid value. | Medium | CONFIRMED duplicate; impact LIVE TEST |
| N6 | `anon` can execute some `SECURITY DEFINER` helpers (found on test DB): `pr_bank` (reveals whether an IBAN is ours), trigger functions, `is_admin/is_active`. | Low–Medium | CONFIRMED |
| N7 | Vault: every active staff can read all items (bank details, Authenticator codes); stored in plain text (`vault-setup.sql`). Documented as by-design. | Medium | CONFIRMED (design decision) |
| N8 | No tests, no CI, no migration ledger; SQL files are run by hand; 6 functions are redefined in several files (`wa_ingest`, `zd_event`, `zd_record`, `track_note`, `track_row`, `crm_health`) so the final behaviour depends on run order. | High (maintainability) | CONFIRMED |
| N9 | Login data volume: `loadLeads()`/`loadNotes()` (`index.html:1545-1546`) fetch ALL rows in pages of 1000; every WhatsApp message is a `lead_notes` row. `pollNow` (`:1626`, every 8 s) reloads config, notifications and more. Full `render()` per change. | Medium (grows) | CONFIRMED |
| N10 | Zadarma signature has no timestamp/replay window (`_zd.js webhookSig`, `same`); comparison itself is constant-time. | Low | CONFIRMED |
| N11 | 117 silent `catch(function(){})` / `catch(e){}` in `index.html`; no central error table (only `crm_health` snapshot, admin button). | Medium | CONFIRMED |
| N12 | `_sb.js:28` error text echoes the production Supabase URL to the browser; `index-with-chat-search.html` (stale backup, contains anon key) – if committed to the repo root it is publicly served. | Low | CONFIRMED |
| N13 | CORS `*` on 5 Edge Functions (token still required). | Low | CONFIRMED |
| N14 | Accessibility: 19 `aria-label`, 8 `role=`, no `prefers-reduced-motion` rule, keyboard use of `<dialog>` OK, contrast/themes OK by design. Responsive: viewport meta + several @media breakpoints (520/760/820/1099/1100/1180/1250 px). | Low–Medium | CONFIRMED / LIVE TEST on phones |
| N15 | Possible leak: 5 realtime channels but only 3 `removeChannel/unsubscribe`; 3 `createObjectURL` vs 2 `revokeObjectURL`. Top-level `setInterval`s are singletons (OK). | Low | POSSIBLE / LIVE TEST (re-login loop) |

## Integration contracts (checks done)
- All `rpc("…")` names used by `index.html`, Edge and Vercel code exist in the SQL files (script check: 0 missing).
- All `.from("table")` names used by the frontend have a `CREATE TABLE` in the SQL files (storage bucket `screenshots` excluded).
- Frontend calls Edge Functions `crm-ai`, `crm-followup`, `crm-tools`, `voice-transcribe`, `whatsapp-send`; Vercel `/api/whatsapp-actions` (widget only). The Zadarma actions endpoint `/api/zadarma-actions` is called from the chat card via the `zdApi` helper.
- Not verifiable offline: that deployed Edge Function names/versions equal these files.

## What I could NOT verify (needs your live access)
1. "Verify JWT" switch on each Edge Function (N1).
2. Real production RLS/policies/grants equal the SQL files (run the read-only queries in `SECURITY-REPORT.md`).
3. Which SQL files were actually run on production, and in which order.
4. Vercel project root, env vars, deployed routes; DualHook webhook URL form (`?key=` or header).
5. Realtime channel behaviour after repeated login/logout; phone layout.

## Deliverables
`FEATURE-MAP.md` · `SECURITY-REPORT.md` · `DATABASE-REPORT.md` · `DEVELOPMENT-ROADMAP.md` (same folder).
