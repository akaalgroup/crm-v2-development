# AKAAL CRM - jo karna hai (27 Nov update)

## Step 1 - Supabase -> SQL Editor (is order vich, har file puri paste karke Run)
Sab files dobara chalaun layi safe ne. Je pehla chalayi hai ta vi kuch nahi vigadda.

1. `whatsapp-setup.sql`   (WhatsApp inbox / names / closed lead)
2. `chat-setup.sql`       (Team chat, notifications, quick replies, System check)
3. `vault-setup.sql`      (Bank / Amadeus / Email vault)
4. `presence-setup.sql`   (Online / Offline + work hours)   <- NAVA
5. `holidays-setup.sql`   (Holidays & leave)               <- NAVA

## Step 2 - Supabase -> Edge Functions
- `whatsapp-send`: nayi `whatsapp-send.ts` paste karke Deploy. "Verify JWT" ON rakho.
- `whatsapp-webhook`: koi badlav nahi (JWT OFF hi rehna chahida).

## Step 3 - GitHub / Vercel
- GitHub vich `index.html` replace karo (Commit). Vercel aap deploy kar dinda hai.
- Browser vich Ctrl+F5. Menu (▼) de thalle "Version 27 Nov 17:00" dikhna chahida.

## Step 4 - Check
- ▼ menu -> **System check** (admin). Sab "set-up parts in place" likhe.
- Je "MISSING" likhe, oh file dobara Run karo.

## Nave features (kithe milde ne)
- Home -> **Customize**: boxes move / resize / hide.
- ▼ menu -> **Theme** (Auto, Light, Dark, Black) te **Colour**.
- Header "● online" chip / ▼ -> **Who is online & work hours**.
- ▼ menu -> **Performance & holidays**.
- 10 minute kuch na karo ta aap logout.

## Security (zaroori)
- Webhook token jehda chat vich dikhya si, ohnu badlo (Supabase secret `WA_WEBHOOK_KEY` + DualHook vich URL/verify token).
- Amadeus password jehda screenshot vich dikhya si, ohnu badlo.
- DualHook App Heartbeat har 14 din.

## Je WhatsApp message client nu na pahunche
- CRM vich laal message aayega "Provider did not confirm...". Oh line bhejo.
