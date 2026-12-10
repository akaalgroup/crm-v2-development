// Supabase Edge Function: crm-ai   (keep "Verify JWT" ON)
// Admin-only helper for the CRM screen "AI & old chats":
//   action "health"      -> tells if ANTHROPIC_API_KEY is set and makes one tiny test call to the AI
//   action "backfill_ai" -> asks the AI about the unclear rows of the old-chats preview (25 per call, press again until 0 left)
// Secrets (same ones the webhook uses): ANTHROPIC_API_KEY, optional AI_MODEL (default claude-haiku-5-5)
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const AI_MODEL = (Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5").trim();
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, "content-type": "application/json" } });

async function callAI(system: string, user: string, max: number): Promise<{ ok: boolean; text: string; err: string }> {
  if (!AI_KEY) return { ok: false, text: "", err: "ANTHROPIC_API_KEY is not set" };
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: AI_MODEL, max_tokens: max, system, messages: [{ role: "user", content: user }] }),
    });
    clearTimeout(to);
    const raw = await r.text();
    if (!r.ok) { let m = raw.slice(0, 200); try { m = JSON.parse(raw)?.error?.message ?? m; } catch { /* keep */ } return { ok: false, text: "", err: "HTTP " + r.status + ": " + m }; }
    return { ok: true, text: String(JSON.parse(raw)?.content?.[0]?.text ?? ""), err: "" };
  } catch (e) { return { ok: false, text: "", err: String(e).slice(0, 150) }; }
}

const SYS = "You classify WhatsApp chats of an air-ticket travel agency (English, Hindi, Punjabi, often written in Roman letters). " +
  "Reply with JSON only, no other text: {\"category\":\"follow_up|ticket_issue|payment_receipt|flight_change|new_inquiry|needs_review\",\"confidence\":\"high|medium|low\",\"reason\":\"max 15 words\"}. " +
  "follow_up = a fare was quoted and client is asking details or still considering. ticket_issue = client accepted the fare and wants the ticket booked/issued. " +
  "payment_receipt = client says payment is made or sent a payment proof. flight_change = date/time change, reschedule, cancellation, refund, name correction on an existing booking. " +
  "new_inquiry = fresh fare/route question or general chat. needs_review = you cannot tell. Use confidence low if unsure.";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await uc.auth.getUser();
    if (!u?.user) return reply({ ok: false, error: "Please log in again." });
    const sb = createClient(URL_, SRV);
    const { data: prof } = await sb.from("profiles").select("role,active").eq("id", u.user.id).maybeSingle();
    if (!prof?.active || prof.role !== "admin") return reply({ ok: false, error: "Admin only." });
    const body = await req.json().catch(() => ({}));

    if (body.action === "health") {
      if (!AI_KEY) return reply({ ok: true, key: false, model: AI_MODEL, note: "ANTHROPIC_API_KEY is not set in Edge Function secrets (or the function was not redeployed after adding it)." });
      const t = await callAI("Reply with the single word OK.", "ping", 5);
      return reply({ ok: true, key: true, key_len: AI_KEY.length, model: AI_MODEL, works: t.ok, answer: t.text.slice(0, 20), error: t.err });
    }

    if (body.action === "backfill_ai") {
      const { data: rows } = await sb.from("wa_backfill").select("lead_id,lead_name,cur_stage,msg_text,msg_at,cat,src,status").eq("status", "proposed").eq("cat", "needs_review").eq("src", "rule").limit(25);
      let done = 0, errs = 0, lastErr = "";
      for (const r of rows ?? []) {
        const { data: notes } = await sb.from("lead_notes").select("text").eq("lead_id", r.lead_id).order("created_at", { ascending: false }).limit(8);
        const user = "Current stage: " + r.cur_stage + "\nLatest message (from client): " + r.msg_text +
          "\nRecent chat, newest first:\n" + (notes ?? []).map((n: any) => "- " + String(n.text ?? "").slice(0, 200)).join("\n");
        const a = await callAI(SYS, user, 150);
        let cat = "needs_review", conf = "low", reason = a.err || "no answer";
        if (a.ok) { const m = a.text.match(/\{[\s\S]*\}/); try { const o = m ? JSON.parse(m[0]) : null; if (o) { cat = String(o.category); conf = String(o.confidence ?? "low"); reason = String(o.reason ?? "").slice(0, 160); } } catch { /* keep */ } }
        else { errs++; lastErr = a.err; }
        const { data: res } = await sb.rpc("wa_backfill_ai_set", { p_lead: r.lead_id, p_cat: cat, p_conf: conf, p_reason: reason });
        await sb.rpc("ai_log_add", { p_wa_id: null, p_lead: r.lead_id, p_name: r.lead_name ?? "", p_stage: r.cur_stage ?? "", p_msg: r.msg_text ?? "", p_cat: cat, p_conf: conf, p_reason: reason, p_result: String(res ?? ""), p_src: "preview" });
        if (a.ok) done++;
      }
      const { count } = await sb.from("wa_backfill").select("lead_id", { count: "exact", head: true }).eq("status", "proposed").eq("cat", "needs_review").eq("src", "rule");
      return reply({ ok: true, done, errors: errs, last_error: lastErr, remaining: errs && !done ? 0 : (count ?? 0) });
    }
    return reply({ ok: false, error: "Unknown action." });
  } catch (e) {
    console.error("crm-ai", String(e));
    return reply({ ok: false, error: "AI helper failed: " + String((e as Error)?.message ?? e).slice(0, 160) });
  }
});
