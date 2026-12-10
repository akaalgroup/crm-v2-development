# REFACTOR TEST REPORT (original single-file CRM vs new Vite build)

**Date:** 10 Dec 2026 · **Compared:** `legacy/index.original.html` (Version 11) vs `npm run build` output.
**Method:** both versions were opened in Chromium (Playwright) against the *same fake Supabase backend* (5 leads, 2 staff, notes, register, finance …), the same fixed clock and the same click script. After every step the full DOM and the **computed style of every element** (all CSS properties) were compared.

## Results
| Check | Result |
|---|---|
| Production build (`vite build`), dev server (`vite`), clean-room `npm install && npm run build`, `npm run check` | OK, no errors, build ≈ 1 s |
| Console errors / page errors, desktop 1440×900 and phone 390×844 | **0** in both versions |
| Supabase clients created / auth listeners | **1 / 1** (same as original) |
| Supabase calls (table names, rpc names, Edge Function names) | Same set and same counts (original and new) |
| Desktop: 83 steps (menu items, dialogs, bell, customise, KPI toggle, tickets, receipts, activity log, team admin, recycle bin, team chat widget, add-lead dialog, lead card + chat panel, stage tabs, chips, search, idle warning + auto logout, theme switcher buttons) | DOM + all computed styles identical in all 83 (2 steps showed a timing difference in the first pass because a debounced render had not finished; re-checked with longer wait: identical) |
| Five themes / tones (light-warm, light-cool, dark-warm, black, light) set directly + through the app's own theme buttons | DOM + computed styles identical |
| Phone layout 390×844, same 83 steps | DOM identical; computed styles identical (2 transition-timing steps re-checked with longer wait: identical) |
| 62 pure functions (WhatsApp formatting, PNR/GDS formatter + parser, language & intent detection, money/profit, dates, phone/e-mail helpers) run with the same inputs in the old and new code | **62 / 62 identical outputs** |
| `localStorage` keys/values | Identical except three timestamp keys (`ag_init`, `ag_tc_init`, `ag_seen`) that store "now" |

## Known, intentional differences
- CSS: custom-property hex colours are lower-case after formatting (`#DCD9D0` → `#dcd9d0`): identical colour.
- CSS minified by Vite: `url("…")` quotes removed: identical result.
- The old duplicate `dkey` function (defined twice) is now defined once (the later one, which was the one actually used).
- Code is formatted with Prettier (no logic change).

## NOT tested (needs your Vercel Preview URL with the real Supabase)
The fake backend cannot prove: real login/password, realtime push, photo/PDF upload and download, WhatsApp send/receive (DualHook), voice-note recording (microphone), pdf.js ticket reading, Zadarma call cards and recordings, AI buttons (Edge Functions), printing/CSV export download, push/desktop notifications, hover/focus states and print CSS.
**Checklist on the Preview URL (15 minutes, use a test lead):**
1. Log in as admin and as staff (private window). Staff must not see Team / Activity log / Recycle bin / cost & profit.
2. Open a lead → write a note → change stage → assign to another user.
3. WhatsApp: send a text, an emoji, a photo, a PDF and a voice note; receive one from your phone; check ✓✓.
4. Open a Zadarma call card; click "Load recording".
5. Tickets: add one manually, mark void; Receipts: open one; Passport box: "Extract from latest file".
6. Menu → each of the 5 themes; reload: theme stays.
7. Phone (real): login, board, open chat, composer toolbar (B / I / S / emoji) not overlapping.
8. Leave the page idle 10 minutes → automatic logout.
9. Browser console (F12) → no red errors.

## Rollback
Keep `legacy/index.original.html` and the old deployment. Vercel → Deployments → previous deployment → **Promote to Production** (about 10 seconds). The database and webhooks are not touched by this change.
