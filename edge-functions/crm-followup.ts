// Supabase Edge Function: crm-followup
// 1) Hourly (scheduled): moves "Quote Sent" leads with no client reply for 24h to "Follow-up", then writes a short AI follow-up draft
//    for every Follow-up lead that has none (Punjabi / Hindi / English, same language and script as the client).
// 2) A logged-in staff member can ask for one draft: body {"lead_id":"..."}.
// Secrets: ANTHROPIC_API_KEY (already set), optional AI_MODEL. Keep "Verify JWT" ON.
// Schedule: Supabase Dashboard -> Integrations -> Cron -> New job -> every hour at minute 5 (cron: 5 * * * *) -> type "Supabase Edge Function" -> crm-followup.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const AI_MODEL = (Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5").trim();
const sb = createClient(URL_, SRV);

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, "content-type": "application/json" } });

function claims(req: Request): { role?: string; sub?: string } {
  try {
    const tok = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b + "=".repeat((4 - b.length % 4) % 4)));
  } catch { return {}; }
}

let aiErr = "";
async function draftFor(it: { name: string; n: number; chat: string[] }): Promise<{ text: string; lang: string } | null> {
  if (!AI_KEY) { aiErr = "ANTHROPIC_API_KEY missing"; return null; }
  const sys = "You write ONE short WhatsApp follow-up message for an air-ticket travel agency (AKAAL GROUP, Italy) to a client who got a fare quote but has not answered for 24 hours. " +
    "Rules: polite, warm, 1-2 short sentences, no pressure, no emojis except at most one. Do NOT invent prices, dates, discounts or deadlines; if the chat shows the route, you may mention it. " +
    "Write in the SAME language AND the SAME script as the client's last message (English, Hindi or Punjabi; Roman letters, Devanagari or Gurmukhi). If the client never wrote, copy the language of the staff's last message. " +
    "If this is a repeated follow-up (number 2 or more) make it even shorter and offer to help with any question. Do not sign with a name. " +
    "Reply with JSON only: {\"lang\":\"en|hi|pa\",\"text\":\"the message\"}";
  const lines = it.chat.map((t) => String(t).replace(/^WhatsApp ↙ /, "CLIENT: ").replace(/^WhatsApp ↗ /, "STAFF: ").slice(0, 300));
  const user = "Client name: " + (it.name || "") + "\nFollow-up number: " + it.n + "\nChat (oldest first):\n" + lines.join("\n");
  try {
    // Gurmukhi / Devanagari text uses many tokens, so allow plenty; "thinking" is switched off so the budget is used for the message itself
    const call = async (withOff: boolean) => {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 25000);
      try {
        return await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST", signal: ctl.signal,
          headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: AI_MODEL, max_tokens: 2000, ...(withOff ? { thinking: { type: "disabled" } } : {}), system: sys, messages: [{ role: "user", content: user }] }),
        });
      } finally { clearTimeout(to); }
    };
    let r = await call(true);
    if (r.status === 400) { console.log("[lat] ai: retry without thinking switch:", (await r.text()).slice(0, 150)); r = await call(false); }
    if (!r.ok) { aiErr = "AI http " + r.status; console.error("ai http", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = await r.json();
    const blocks: { type?: string; text?: string }[] = Array.isArray(j?.content) ? j.content : [];
    const raw = blocks.filter((x) => x?.type === "text" || typeof x?.text === "string").map((x) => String(x.text ?? "")).join("\n").trim();
    console.log("[lat] ai raw:", raw.slice(0, 200).replace(/\s+/g, " "));
    let text = "", lang = "";
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) { try { const o = JSON.parse(m[0]); text = typeof o?.text === "string" ? o.text : ""; lang = String(o?.lang ?? ""); } catch { /* fall through to the plain-text way */ } }
    if (!text.trim() && raw) {          // the AI answered with plain text instead of JSON: use it as the draft
      text = raw.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").replace(/^\s*"text"\s*:\s*/i, "").replace(/^["'\u201c]+|["'\u201d,]+$/g, "").trim();
    }
    if (!text.trim()) { aiErr = "AI gave no text (stop: " + String(j?.stop_reason ?? "?") + ")"; return null; }
    if (!lang) lang = /[\u0A00-\u0A7F]/.test(text) ? "pa" : /[\u0900-\u097F]/.test(text) ? "hi" : "";
    return { text: text.trim().slice(0, 1000), lang: lang.slice(0, 8) };
  } catch (e) { aiErr = "AI fail " + String(e).slice(0, 100); console.error("ai fail", String(e)); return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const t0 = Date.now();
  try {
    const c = claims(req);
    const body = await req.json().catch(() => ({}));
    const one = body?.lead_id ? String(body.lead_id) : null;
    let moved = 0;
    if (c.role === "service_role") {
      if (!one) { const m = await sb.rpc("followup_run", { p_hours: 24 }); if (m.error) console.error("followup_run", m.error.message); else moved = (m.data ?? []).length; }
    } else if (c.role === "authenticated" && c.sub && one) {
      const { data: p } = await sb.from("profiles").select("active").eq("id", c.sub).maybeSingle();
      if (!p?.active) return reply({ ok: false, error: "Your account is not active." });
    } else return reply({ ok: false, error: "Not allowed." });

    const need = await sb.rpc("followup_need_draft", { p_lead: one, p_limit: one ? 1 : 20 });
    if (need.error) { console.error("need_draft", need.error.message); return reply({ ok: false, error: "Run followup-setup.sql in Supabase first." }); }
    const list: { lead: string; name: string; n: number; chat: string[] }[] = need.data ?? [];
    let done = 0, failed = 0;
    const queue = list.slice();
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift()!;
        const d = await draftFor(it);
        if (!d) { failed++; continue; }
        const s = await sb.rpc("followup_set_draft", { p_lead: it.lead, p_text: d.text, p_lang: d.lang });
        if (s.error) { console.error("set_draft", s.error.message); failed++; } else done++;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    console.log("[lat] followup moved", moved, "drafts", done, "failed", failed, (Date.now() - t0) + "ms", aiErr);
    return reply({ ok: failed === 0 || done > 0, moved, drafts: done, failed, error: failed && !done ? (aiErr || "AI draft failed") : undefined });
  } catch (e) {
    console.error("crm-followup", String(e));
    return reply({ ok: false, error: "Failed: " + String((e as Error)?.message ?? e).slice(0, 160) });
  }
});
