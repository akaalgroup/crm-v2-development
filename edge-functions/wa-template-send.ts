// Supabase Edge Function: wa-template-send     (turn "Verify JWT" OFF for this one - it is protected by ZD_TPL_KEY instead)
// Called ONLY by our Vercel Zadarma webhook after a call: sends one approved WhatsApp template through the SAME DualHook / Meta secrets the CRM already uses
// (WA_SEND_URL, WA_SEND_HEADER_NAME, WA_SEND_HEADER_VALUE). One new secret: ZD_TPL_KEY (any long random text) - put the SAME value in Supabase secrets and in Vercel variables.
// Body: { "to": "393331234567", "name": "akaal_call_thanks", "lang": "en" }     Header: x-webhook-key: <ZD_TPL_KEY>
// Answer: { ok:true, id }  or  { ok:false, code, error }   (code 131026 = the number is not on WhatsApp)
function cleanVal(v: string): string {
  let s = (v ?? "").trim();
  const m = s.match(/Bearer\s+([^\s"'\\]+)/i);
  if (/curl|-H\s|\\\s*$/m.test(s) && m) s = "Bearer " + m[1];
  return s.split(/["'\\\r\n]/)[0].trim();
}
function cleanUrl(v: string): string { const m = (v ?? "").match(/https?:\/\/[^\s"'\\]+/); return m ? m[0] : (v ?? "").trim(); }

const KEY = (Deno.env.get("ZD_TPL_KEY") ?? Deno.env.get("WA_WEBHOOK_KEY") ?? "").trim();   // ZD_TPL_KEY = a shared password between Vercel and this function (same value in both places)
const SEND_URL = cleanUrl(Deno.env.get("WA_SEND_URL") ?? "");
const HNAME = cleanVal(Deno.env.get("WA_SEND_HEADER_NAME") ?? "Authorization") || "Authorization";
const HVALUE = cleanVal(Deno.env.get("WA_SEND_HEADER_VALUE") ?? "");
const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ ok: false, error: "POST only" }, 405);
  if (!KEY || (req.headers.get("x-webhook-key") ?? "").trim() !== KEY) return reply({ ok: false, error: "forbidden" }, 403);
  if (!SEND_URL || !HVALUE) return reply({ ok: false, error: "WA_SEND_URL / WA_SEND_HEADER_VALUE are not set in Supabase secrets" });
  let b: any = {}; try { b = await req.json(); } catch { /* empty */ }
  const to = String(b?.to ?? "").replace(/\D/g, "");
  const name = String(b?.name ?? "").trim(), lang = String(b?.lang ?? "en").trim();
  if (to.length < 9 || to.length > 15 || !/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-zA-Z_-]{2,10}$/.test(lang)) return reply({ ok: false, error: "bad request" });
  try {
    const r = await fetch(SEND_URL, {
      method: "POST", headers: { "content-type": "application/json", [HNAME]: HVALUE },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: lang } } }),
    });
    const t = await r.text(); let j: any = {}; try { j = JSON.parse(t); } catch { /* not json */ }
    const id = j?.messages?.[0]?.id;
    if (r.ok && id) return reply({ ok: true, id });
    return reply({ ok: false, code: j?.error?.code ?? null, error: j?.error?.error_user_msg || j?.error?.message || t.slice(0, 200) || ("HTTP " + r.status) });
  } catch (e) { return reply({ ok: false, error: "Could not reach the WhatsApp provider: " + String((e as Error)?.message ?? e) }); }
});
