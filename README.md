# AKAAL GROUP CRM – modular frontend (Vite + vanilla JavaScript ES modules)

Same CRM, same screens, same database. The 635 KB single `index.html` was split into CSS files and ES modules.
No React / no framework. Nothing in `database/`, `edge-functions/` or the webhook URLs changed.

## Folders
```
index.html            page shell (all element IDs unchanged) + script tags
src/main.js           entry: loads CSS, runs boot()
src/boot.js           runs every start-up step in the ORIGINAL order (generated)
src/css/              main.css (imports the others in cascade order) variables · layout · components · dashboard · themes
src/js/               auth · navigation · dashboard · leads · ticketing · whatsapp · zadarma · ai · employees · payments
                      documents · notifications · reports · settings · vault · utils · state
src/js/components/    modal · tables · forms · toast · sidebar · header
src/js/services/      supabase (the ONE client config) · api (data loading + realtime) · storage · permissions · logger
public/               akaal-logo.png, whatsapp-call-widget.js (served as /…)
api/                  Vercel serverless functions = webhooks (URLs unchanged)
database/  edge-functions/  vercel-api/  docs/      as before (vercel-api/ = reference copy of api/)
legacy/index.original.html   the old single-file CRM, kept until you have tested the new one
REFACTOR-MAP.md       every old function → new module
```

## Commands
```
npm install
npm run dev       # http://localhost:5173  (uses .env.development)
npm run build     # production build into dist/
npm run preview   # open the production build locally
npm run check     # safety check: no secrets in browser files, imports ok, webhook routes present
```

## Environment values (browser side, all PUBLIC)
`.env.production` / `.env.development` hold: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_WA_API_BASE`.
These are exactly the values the old `index.html` already contained. For a **new/test Supabase project** copy `.env.example` to `.env.local` and put your own values.
**Never** put service_role, Anthropic, OpenAI, Zadarma or WhatsApp keys in any `VITE_` variable or `src/` file. They stay in Vercel *Environment Variables* and Supabase *Secrets* (used only by `api/` and `edge-functions/`).

## Deploy on Vercel (GitHub → Vercel, same project as now)
1. Test first on a **branch** (e.g. `vite-refactor`): Vercel creates a separate *Preview URL* for it; production stays untouched.
2. Vercel → Project → Settings → General: Framework Preset **Vite**, Build Command `vite build` (or `npm run build`), Output Directory `dist`, Install Command `npm install`. (`vercel.json` already says this.)
3. Environment Variables for the API (`SUPABASE_SERVICE_ROLE_KEY`, `ZADARMA_KEY`, …) stay exactly as they are.
4. Open the Preview URL, log in, go through the checklist in `docs/REFACTOR-TEST-REPORT.md`.
5. Merge to `main` only when everything is OK.
6. **Rollback in 10 seconds:** Vercel → Deployments → pick the previous deployment → *Promote to Production*.

Webhook URLs do NOT change: `/api/webhooks/zadarma`, `/api/zadarma-webhook`, `/api/whatsapp-webhook`, `/api/whatsapp-actions`, `/api/zadarma-actions`.
