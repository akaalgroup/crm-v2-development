# Meta WhatsApp Cloud API + Calling – setup

## Where each file goes (your GitHub repo = Vercel project)
```
index.html                      (replace) - stays on GitHub Pages (akaalgroup.github.io/lead-manager); edit the line window.WA_API_BASE = your Vercel address
whatsapp-call-widget.js         (new, same folder as index.html)
api/_sb.js                      (new)
api/whatsapp-webhook.js         (new)  -> https://YOUR-SITE.vercel.app/api/whatsapp-webhook
api/whatsapp-actions.js         (new)  -> https://YOUR-SITE.vercel.app/api/whatsapp-actions
```
Supabase -> SQL Editor: run `whatsapp-calls-setup.sql` once.

## Vercel -> Settings -> Environment Variables (then Redeploy)
| name | value |
|---|---|
| WHATSAPP_TOKEN | permanent System User token (whatsapp_business_messaging + whatsapp_business_management) |
| WHATSAPP_PHONE_NUMBER_ID | from Meta -> WhatsApp -> API Setup |
| WHATSAPP_VERIFY_TOKEN | any secret word you choose |
| WHATSAPP_APP_SECRET | Meta App -> Settings -> Basic -> App Secret |
| SUPABASE_URL | https://xxxx.supabase.co |
| SUPABASE_SERVICE_ROLE_KEY | Supabase -> Settings -> API (service_role, NEVER in index.html) |
| WA_WEBHOOK_KEY | same value as your existing Supabase secret WA_WEBHOOK_KEY |
| WA_DEFAULT_CC | 39 (optional) |

## Meta side
1. App -> WhatsApp -> Configuration: Callback URL = `/api/whatsapp-webhook`, Verify token = WHATSAPP_VERIFY_TOKEN. Subscribe fields: **messages** and **calls**.
2. Enable calling on the number (WhatsApp Manager -> Phone numbers -> Calls, or POST /{PHONE_NUMBER_ID}/settings with calling status ENABLED). Calling needs an eligible business number.
3. Supabase secrets of the OLD function `whatsapp-webhook` (media download): `WA_MEDIA_TOKEN` = same token as WHATSAPP_TOKEN; `WA_MEDIA_URL` = `https://graph.facebook.com/v21.0/{id}`.
4. Sending from the CRM: either keep the old `whatsapp-send` function and change its secrets to `WA_SEND_URL=https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>/messages`, `WA_SEND_HEADER_NAME=Authorization`, `WA_SEND_HEADER_VALUE=Bearer <WHATSAPP_TOKEN>`, or call `/api/whatsapp-actions` (send_text / send_media / send_template).

## How it works
* Messages, voice notes, photos, PDFs and ticks are forwarded unchanged to your existing Supabase `whatsapp-webhook`, so chat, auto-stage, AI tags and PDF register keep working.
* Calls: Meta -> `/api/whatsapp-webhook` -> row in `whatsapp_calls` -> Supabase Realtime -> popup on every staff screen.
* Accept: browser builds the SDP answer -> `call_accept` -> one SQL UPDATE (`answered_by IS NULL`) lets only the first agent win -> `pre_accept` + `accept` to Meta. The others get "Answered by a colleague".
* Outbound: first press 🔔 (permission request, client must tap Allow), then 📞. Meta's SDP answer comes back by webhook into `whatsapp_calls.sdp_answer`.
