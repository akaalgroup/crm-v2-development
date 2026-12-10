// Supabase Edge Function: voice-transcribe   (keep "Verify JWT" ON)
// Turns a client's WhatsApp voice note into text (speech-to-text) + a one-line gist, and saves it in public.voice_tr.
// Secrets needed:  OPENAI_API_KEY  (speech-to-text)      ANTHROPIC_API_KEY (one-line gist, already set for the other functions)
// Optional:        STT_MODEL (default whisper-1; "gpt-4o-mini-transcribe" is cheaper), AI_MODEL (default claude-haiku-5-5)
// Body: { "note_id": "<lead_notes.id>" }      Returns: { ok, transcript, gist }  or  { ok:false, error }
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OAI = (Deno.env.get("OPENAI_API_KEY") ?? "").trim();
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const AI_MODEL = (Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5").trim();
const STT = (Deno.env.get("STT_MODEL") ?? "whisper-1").trim();
const BUCKET = "screenshots";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, "content-type": "application/json" } });

async function gistOf(text: string): Promise<string> {
  const fallback = text.replace(/\s+/g, " ").slice(0, 110);
  if (!AI_KEY || text.length < 40) return fallback;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: AI_MODEL, max_tokens: 90,
        system: "You summarise a client's voice message sent to an air-ticket and immigration office. The text may be Punjabi, Hindi or English (any script). Write ONE short line in English (max 22 words). Keep route, dates, number of passengers, price and what the client wants. No quotes, no preamble.",
        messages: [{ role: "user", content: text.slice(0, 3000) }],
      }),
    });
    clearTimeout(to);
    if (!r.ok) return fallback;
    const g = String((await r.json())?.content?.[0]?.text ?? "").replace(/\s+/g, " ").trim();
    return g || fallback;
  } catch { return fallback; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const who = createClient(URL_, ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await who.auth.getUser();
    if (!u?.user) return reply({ ok: false, error: "Not signed in" });
    const srv = createClient(URL_, SRV);
    const { data: prof } = await srv.from("profiles").select("active").eq("id", u.user.id).maybeSingle();
    if (!prof || prof.active === false) return reply({ ok: false, error: "Account not active" });

    const body = await req.json().catch(() => ({}));
    const id = String(body?.note_id ?? "");
    if (!id) return reply({ ok: false, error: "note_id missing" });

    const { data: done } = await srv.from("voice_tr").select("transcript,gist").eq("note_id", id).maybeSingle();
    if (done) return reply({ ok: true, transcript: done.transcript, gist: done.gist, cached: true });

    if (!OAI) return reply({ ok: false, error: "OPENAI_API_KEY is not set in the function secrets" });
    const { data: n } = await srv.from("lead_notes").select("id,lead_id,media_type,image,mime_type,file_name").eq("id", id).maybeSingle();
    if (!n || n.media_type !== "audio" || !n.image) return reply({ ok: false, error: "This note is not a voice message" });
    const path = String(n.image).replace(/^sb:/, "");
    const dl = await srv.storage.from(BUCKET).download(path);
    if (dl.error || !dl.data) return reply({ ok: false, error: "Could not read the audio file" });
    if (dl.data.size > 24 * 1048576) return reply({ ok: false, error: "Voice note is too long (max 24 MB)" });

    const ext = (path.split(".").pop() || "ogg").toLowerCase();
    const fd = new FormData();
    fd.append("file", new File([dl.data], "voice." + ext, { type: n.mime_type || "audio/ogg" }));
    fd.append("model", STT);
    fd.append("response_format", "json");
    fd.append("prompt", "Travel office call. Punjabi, Hindi or English. Words: PNR, ticket, passport, Delhi, Amritsar, Rome, Milan, Brescia, Dubai, Doha, baggage, visa.");
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 60000);
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + OAI }, body: fd, signal: ctl.signal });
    clearTimeout(to);
    const raw = await r.text();
    if (!r.ok) { let m = raw.slice(0, 200); try { m = JSON.parse(raw)?.error?.message ?? m; } catch { /* keep */ } return reply({ ok: false, error: "Speech-to-text failed: " + m }); }
    const text = String(JSON.parse(raw)?.text ?? "").trim();
    if (!text) return reply({ ok: false, error: "No speech found in this voice note" });

    const gist = await gistOf(text);
    await srv.from("voice_tr").upsert({ note_id: id, lead_id: n.lead_id, transcript: text, gist });
    return reply({ ok: true, transcript: text, gist });
  } catch (e) {
    return reply({ ok: false, error: String(e).slice(0, 160) });
  }
});
