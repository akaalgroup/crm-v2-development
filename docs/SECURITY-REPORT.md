# SECURITY-REPORT

Labels: **CONFIRMED** (seen in source) · **POSSIBLE** · **LIVE TEST** (needs dashboard/production). No exploit was attempted; production was not touched.

## A. Summary table
| ID | Sev | Issue | File / function / policy | Status |
|---|---|---|---|---|
| S1 | High | Staff can read & edit ticket purchase price, consolidator, profit | `register-setup.sql` policy `"reg read"/"reg update"`; `index.html` `regLoad`, `regProfit`, CSV export | CONFIRMED |
| S2 | High | Any active staff can read/edit/**delete** passport data; plain text; passport photos readable via storage | `docs-setup.sql` policies `"docs read/update/delete"`; `storage-setup.sql` `"shots read"` | CONFIRMED |
| S3 | High | Webhook failures return HTTP 200 → events/messages silently lost | `vercel/api/zadarma-webhook.js` (catch, final `res.status(200)`); `whatsapp-webhook.ts` (`wa_ingest` error → `continue`; reply `{ok:true}`) | CONFIRMED |
| S4 | High until verified | Edge Functions decode JWT without verifying; `service_role` claim from the unverified token unlocks bulk follow-up | `crm-followup.ts claims()`, `crm-tools.ts claims()`, `whatsapp-send.ts userIdOf()` | POSSIBLE / LIVE TEST ("Verify JWT" must be ON) |
| S5 | Medium | No HTTP security headers / CSP; 89 `innerHTML` sites; tokens in localStorage | `vercel/vercel.json`; `index.html` (`persistSession:true` line 2959) | CONFIRMED |
| S6 | Medium | Client PII written to logs (phone, message text, first 1500 chars of payload) | `whatsapp-webhook.ts:297` | CONFIRMED |
| S7 | Medium | Webhook secret accepted in URL (`?key=`, last path segment) | `whatsapp-webhook.ts` (okKey block, ~line 284-291) | CONFIRMED |
| S8 | Medium | Direct SQL writes to Auth internals; password change does not revoke sessions | `add-users.sql:15,23,38` | CONFIRMED |
| S9 | Medium | Phone-suffix matching can attach a message/call to the wrong client (privacy leak between clients) | `wa_ingest`, `zd_event` | CONFIRMED |
| S10 | Medium | Vault readable by all staff, plain text (bank, Authenticator codes) | `vault-setup.sql` policy `"vault read"` | CONFIRMED (design) |
| S11 | Medium | XSS review incomplete: 47 `innerHTML` lines without a visible `esc(` | `index.html` (e.g. 966, 1015, 1043, 1220, 1237) | POSSIBLE (needs line-by-line review) |
| S12 | Medium | No MFA for admins; idle logout is client-side only (10 min) | `index.html idleChk:1200`; Supabase Auth settings | CONFIRMED / LIVE TEST |
| S13 | Low–Med | `anon` can execute definer helpers (`pr_bank` etc.) | `receipts-setup.sql:110` | CONFIRMED |
| S14 | Low–Med | Bucket has no size/mime limits | `storage-setup.sql:2` | CONFIRMED |
| S15 | Low | Zadarma signature has no replay window | `vercel/api/_zd.js webhookSig` | CONFIRMED |
| S16 | Low | CORS `*` on 5 Edge Functions | `crm-ai/followup/tools.ts`, `voice-transcribe.ts`, `whatsapp-send.ts` | CONFIRMED |
| S17 | Low | Prod URL echoed in an error to the browser; stale `index-with-chat-search.html` may be public | `vercel/api/_sb.js:28` | CONFIRMED |
| S18 | Low | DualHook key was exposed earlier in a screenshot; not confirmed rotated | operational | OPEN |

## B. Requested control-by-control review
1. **RLS** – enabled on 23/23 tables; `anon` has 0 table grants; `SECURITY DEFINER` functions all pin `search_path` (0 unpinned in test DB). Policy detail in DATABASE-REPORT §2. **Good baseline.**
2. **Storage** – private bucket, signed URLs in UI, delete admin-only; but read is "any active staff" for all content (S2, S14).
3. **Role-based access** – two roles. Enforced in DB: lead delete, `lead_finance`, user creation/password (`is_admin()` inside `add-users.sql`), `pr_settings_*`. **Enforced only in the UI** (hide button): anything else an admin-only screen shows from tables staff can read (register purchase price, S1).
4. **Financial visibility** – `lead_finance` (cost/sell/profit) protected correctly. **Not** protected: `ticket_register.pur_price/price/consolidator`, `payment_receipts.amount`, manual Price/Consolidator inside `leads.data`.
5. **Authentication / session** – Supabase Auth; signups should be disabled (README step); new users start inactive until admin approves (`handle_new_user`); idle logout 10 min client-side; refresh tokens persist in localStorage; no MFA.
6. **Webhook signatures** – Zadarma: HMAC compare with `timingSafeEqual` (good), missing replay window. Meta/Vercel `whatsapp-webhook.js`: `x-hub-signature-256` with `timingSafeEqual` (good). DualHook/Edge `whatsapp-webhook.ts`: shared key (header/URL) or HMAC if `APP_SECRET` set; **key is a static shared secret** (S7). `wa-template-send.ts`: key header `x-webhook-key`, JWT off by design.
7. **Retries / duplicates** – duplicates blocked (`wa_inbox.wa_id` PK, `call_logs.pbx_call_id unique`, `zd_wa_plan` atomic "pending" mark). Retries: none – every failure path answers 200 (S3); template send has `retry` result code but no scheduler.
8. **Zadarma recording / AI** – see AUDIT-REPORT item 5; recording URL stored in `call_logs.recording_url`; link expiry handled by "renew" button. Transcription → OpenAI-compatible STT, summary → Claude; secrets only in Vercel env.
9. **Secrets** – none in frontend or ZIP; service-role key only in Edge/Vercel env. Hard-coded: project URL & anon key (public by design).

## C. Live tests to schedule (safe, non-destructive)
| Test | Expect |
|---|---|
| Supabase → Edge Functions → each function: "Verify JWT" | ON for `crm-ai, crm-followup, crm-tools, voice-transcribe, whatsapp-send`; OFF only for `whatsapp-webhook`, `wa-template-send` |
| Call `crm-followup` with the anon key (no user) from curl | `Not allowed` |
| Log in as a staff test user → open Register / open lead with passport | Confirms S1/S2 exposure in UI |
| Staff test user: `select * from lead_finance` via REST | 0 rows |
| Send a webhook with a wrong key/signature | 403 |
| Stop Supabase write (wrong service key in a *preview* deployment) → send test webhook | Confirms S3 (200 despite failure) |
| Browser DevTools → Network on `index.html` | confirm absence of CSP (S5) |

## D. Recommended fixes (not applied)
S3: return 5xx on save failure + `webhook_events` table with retry; S1/S2: new policies (admin-only columns via a view or separate table; delete admin-only; access log); S4: verify signature (`auth.getUser`) in every function; S5: headers in `vercel.json`; S6/S7: stop logging payloads, header-only keys + rotation; S8: Admin API via Edge Function; S9: store `phone_e164` column, exact match first, 10-digit fallback only if unique; S10: encrypt vault fields (pgsodium/Vault) or restrict to admin.
