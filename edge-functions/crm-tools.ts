// Supabase Edge Function: crm-tools   (keep "Verify JWT" ON; only logged-in, active staff can use it)
//  action "passport": {"lead_id":"...","path":"wa/in/xxx.jpg" (optional)}  -> the AI reads the passport / ID photo or PDF and saves name, number, birth date, expiry
//  action "translate": {"text":"client message in Italian / Hindi / Punjabi / other Indian language"} -> short English translation (shown under the message in the chat)
//  action "gds":      {"text":"raw Sabre / Amadeus text","lang":"en|pa|pa-gur|hi|hi-dev"}  -> clean WhatsApp quote message
// Secrets used: ANTHROPIC_API_KEY (already set), optional AI_MODEL (default claude-haiku-5-5), optional AI_MODEL_QUOTE (model for the GDS formatter)
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const AI_MODEL = (Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5").trim();
const AI_QUOTE = (Deno.env.get("AI_MODEL_QUOTE") ?? "").trim() || AI_MODEL;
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
function b64(u: Uint8Array): string { let s = ""; const C = 0x8000; for (let i = 0; i < u.length; i += C) s += String.fromCharCode(...u.subarray(i, i + C)); return btoa(s); }

// one call to the AI; "thinking" is switched off so the token budget is used for the answer (retried without the switch if the API refuses it)
async function ai(model: string, system: string, content: unknown, maxTokens: number): Promise<{ text: string; err: string }> {
  if (!AI_KEY) return { text: "", err: "ANTHROPIC_API_KEY is missing" };
  const call = async (off: boolean) => {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 50000);
    try {
      return await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal: ctl.signal,
        headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: maxTokens, ...(off ? { thinking: { type: "disabled" } } : {}), system, messages: [{ role: "user", content }] }),
      });
    } finally { clearTimeout(to); }
  };
  try {
    let r = await call(true);
    if (r.status === 400) r = await call(false);
    if (!r.ok) { const tx = (await r.text()).slice(0, 200); console.error("ai http", r.status, tx); return { text: "", err: "AI error " + r.status }; }
    const j = await r.json();
    const text = (Array.isArray(j?.content) ? j.content : []).filter((x: { type?: string; text?: string }) => x?.type === "text" || typeof x?.text === "string").map((x: { text?: string }) => String(x.text ?? "")).join("\n").trim();
    if (!text) return { text: "", err: "AI gave no text (stop: " + String(j?.stop_reason ?? "?") + ")" };
    return { text, err: "" };
  } catch (e) { console.error("ai fail", String(e)); return { text: "", err: "AI did not answer in time" }; }
}

const PASSPORT_PROMPT = "You read ONE file (photo, scan or PDF) sent to an air-ticket travel agency in Italy. Reply with JSON only, no other text: " +
  "{\"kind\":\"identity|payment|other\",\"confidence\":\"high|medium|low\",\"doc_type\":\"passport|id_card|residence_permit|visa|other\"," +
  "\"passengers\":[{\"surname\":\"\",\"given_names\":\"\",\"doc_number\":\"\",\"dob\":\"YYYY-MM-DD\",\"expiry\":\"YYYY-MM-DD\"}]}. " +
  "kind=identity: passport data page, ID card, residence permit (Permesso di Soggiorno) or visa. passengers = one entry per person / document you can see. " +
  "Copy names and the document number exactly as printed; if the two machine-readable (MRZ) lines at the bottom are visible, use them to confirm the spelling and the number. " +
  "Dates must be YYYY-MM-DD (date of birth and date of expiry). Use null for anything you cannot read - never guess. Do not output any other personal data (address, parents, personal number). " +
  "kind=other for anything that is not an identity document.";

async function actPassport(uid: string, body: Record<string, unknown>) {
  const leadId = String(body.lead_id ?? "");
  if (!leadId) return { ok: false, error: "No lead." };
  let path = String(body.path ?? "");
  if (path) {
    if (path.includes("..")) return { ok: false, error: "Invalid file." };
    const q = await sb.from("lead_notes").select("id").eq("lead_id", leadId).eq("image", "sb:" + path).limit(1);
    if (!q.data?.length) return { ok: false, error: "This file does not belong to this client." };
  } else {
    const q = await sb.from("lead_notes").select("image,media_type,created_at").eq("lead_id", leadId).in("media_type", ["image", "document"]).not("image", "is", null).order("created_at", { ascending: false }).limit(5);
    const rows = (q.data ?? []).filter((r: { image: string }) => String(r.image).startsWith("sb:"));
    if (!rows.length) return { ok: false, error: "No photo or PDF found in this chat." };
    // newest file first; skip the ones already read
    const done = await sb.from("lead_documents").select("source_path").eq("lead_id", leadId);
    const have = new Set((done.data ?? []).map((d: { source_path: string }) => d.source_path));
    const pick = rows.find((r: { image: string }) => !have.has(String(r.image).slice(3))) ?? rows[0];
    path = String(pick.image).slice(3);
  }
  const dl = await sb.storage.from("screenshots").download(path);
  if (dl.error || !dl.data) return { ok: false, error: "Could not open the file." };
  const bytes = new Uint8Array(await dl.data.arrayBuffer());
  const ext = path.split(".").pop()!.toLowerCase();
  const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
  const isPdf = mime === "application/pdf";
  if (bytes.length > (isPdf ? 20e6 : 4.5e6)) return { ok: false, error: "The file is too big for the AI (photo max 4.5 MB, PDF max 20 MB)." };
  const block = isPdf ? { type: "document", source: { type: "base64", media_type: mime, data: b64(bytes) } } : { type: "image", source: { type: "base64", media_type: mime, data: b64(bytes) } };
  const r = await ai(AI_MODEL, PASSPORT_PROMPT, [block, { type: "text", text: "Read this document." }], 1500);
  if (!r.text) return { ok: false, error: r.err };
  let o: Record<string, unknown> | null = null;
  try { const m = r.text.match(/\{[\s\S]*\}/); o = m ? JSON.parse(m[0]) : null; } catch { o = null; }
  if (!o) return { ok: false, error: "The AI answer could not be read. Try again." };
  if (o.kind !== "identity") return { ok: false, error: "The AI says this file is not a passport / ID / permit / visa." };
  const pax = Array.isArray(o.passengers) ? o.passengers as Record<string, unknown>[] : [];
  let saved = 0;
  for (const p of pax) {
    const s = await sb.rpc("doc_save", { p_lead: leadId, p_wa: null, p_path: path, p_p: { ...p, doc_type: p.doc_type ?? o.doc_type }, p_by: "ai-manual" });
    if (s.error) { console.error("doc_save", s.error.message); return { ok: false, error: "Run docs-setup.sql in Supabase first." }; }
    if (s.data) saved++;
  }
  if (!saved) return { ok: false, error: "The AI could not read any details from this file." };
  console.log("[lat] passport read", saved, "by", uid);
  return { ok: true, saved, confidence: o.confidence ?? "" };
}

const LANGS: Record<string, string> = {
  en: "English",
  pa: "Punjabi written in Roman letters (the way people type Punjabi on WhatsApp, e.g. 'Sat Sri Akal ji')",
  "pa-gur": "Punjabi in Gurmukhi script (ਪੰਜਾਬੀ)",
  hi: "Hindi written in Roman letters (e.g. 'Namaste ji')",
  "hi-dev": "Hindi in Devanagari script (हिन्दी)",
};
async function actGds(body: Record<string, unknown>) {
  const raw = String(body.text ?? "").trim().slice(0, 6000);
  if (raw.length < 15) return { ok: false, error: "Paste the Sabre / Amadeus text first." };
  const lang = LANGS[String(body.lang ?? "en")] ?? LANGS.en;
  const sys = "You are an experienced air-ticket agent. You get RAW text copied from a GDS (Sabre or Amadeus): itinerary lines, fare quote, PNR or price display. " +
    "Turn it into ONE clean WhatsApp message to the client. Reply with the message text only (no JSON, no explanations). Language of the message: " + lang + ". " +
    "Layout (omit a part if the text does not contain it): a short greeting; then each flight on its own lines: airline name + flight number, date, route with airport codes and city names, departure -> arrival times (add +1 for next-day arrival), duration or layover city/time if you can see it, number of stops; " +
    "then baggage allowance if mentioned (e.g. 1PC / 23KG, hand baggage); then the TOTAL price with currency exactly as in the text (per passenger or total, say which if the text shows it); fare rules only if clearly shown; " +
    "then one polite closing line asking the client to confirm if they want to book. " +
    "Use WhatsApp formatting: *bold* for the route and the price, one blank line between parts, a few simple emojis such as ✈️ at most. Keep it short and easy to read. " +
    "NEVER invent anything: no prices, times, baggage, refund or change rules that are not in the text. Convert airline codes to airline names and airport codes to cities only when you are sure. Keep dates as they appear (do not add a year unless it is in the text). " +
    "Never output booking codes (PNR / record locator) or passenger document data.";
  const r = await ai(AI_QUOTE, sys, "RAW GDS TEXT:\n" + raw, 2000);
  if (!r.text) return { ok: false, error: r.err };
  return { ok: true, message: r.text.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim() };
}

async function actTranslate(body: Record<string, unknown>) {
  const raw = String(body.text ?? "").trim().slice(0, 1500);
  if (raw.length < 2) return { ok: false, error: "No text." };
  const sys = "You translate WhatsApp messages written by clients of an Italian air-ticket and immigration agency into short, plain English for the staff. " +
    "The message can be Italian, Hindi, Punjabi (Gurmukhi script or Roman letters), another Indian language, or a mix (Hinglish / Punglish). " +
    "Reply with the English translation only: no quotes, no notes, no explanations. Keep names, numbers, dates, PNR codes, airport codes and amounts exactly as written. " +
    "If the client asks to change a date, cancel a ticket or get a refund, make that clear. Never add information that is not in the message.";
  const r = await ai(AI_MODEL, sys, raw, 500);
  if (!r.text) return { ok: false, error: r.err };
  return { ok: true, message: r.text.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim() };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const t0 = Date.now();
  try {
    const c = claims(req);
    if (c.role !== "authenticated" || !c.sub) return reply({ ok: false, error: "Please log in again." });
    const { data: p } = await sb.from("profiles").select("active").eq("id", c.sub).maybeSingle();
    if (!p?.active) return reply({ ok: false, error: "Your account is not active." });
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "");
    let out: Record<string, unknown>;
    if (action === "passport") out = await actPassport(c.sub, body);
    else if (action === "gds") out = await actGds(body);
    else if (action === "translate") out = await actTranslate(body);
    else out = { ok: false, error: "Unknown action." };
    console.log("[lat] crm-tools", action, out.ok ? "ok" : "fail: " + String(out.error), (Date.now() - t0) + "ms");
    return reply(out);
  } catch (e) {
    console.error("crm-tools", String(e));
    return reply({ ok: false, error: "Failed: " + String((e as Error)?.message ?? e).slice(0, 160) });
  }
});
