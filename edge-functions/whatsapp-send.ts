// Supabase Edge Function: whatsapp-send
// A logged-in, active CRM user sends a WhatsApp message to a client: text, photo, PDF/document, voice/audio, video, office location, quoted reply (reply_to), emoji reaction (react), approved template (template).
// Secrets to add (Edge Functions -> Secrets), copied from your WhatsApp provider's "send message" page:
//   WA_SEND_URL           the full "send messages" address, e.g. https://graph.facebook.com/v21.0/<PHONE_NUMBER_ID>/messages
//   WA_SEND_HEADER_NAME   header that carries your key, e.g. Authorization   (default: Authorization)
//   WA_SEND_HEADER_VALUE  the key as the provider wants it, e.g. Bearer EAAG...   or just the key for X-API-Key styles
//   WA_DEFAULT_CC         optional country code for numbers saved without one, e.g. 39
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY exist automatically. Keep "Verify JWT" ON for this function.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Secrets are often pasted with extra text (a whole curl example, quotes, line breaks). Clean them so one bad paste does not break everything.
function cleanVal(v: string): string {
  let s = (v ?? "").trim();
  const m = s.match(/Bearer\s+([^\s"'\\]+)/i);
  if (/curl|-H\s|\\\s*$/m.test(s) && m) s = "Bearer " + m[1];
  return s.split(/["'\\\r\n]/)[0].trim();
}
function cleanUrl(v: string): string { const m = (v ?? "").match(/https?:\/\/[^\s"'\\]+/); return m ? m[0] : (v ?? "").trim(); }
const isPlaceholder = (s: string) => /YOUR[_-]?KEY|xxxx|<.*>/i.test(s);

const SEND_URL = cleanUrl(Deno.env.get("WA_SEND_URL") ?? "");
const HNAME = cleanVal(Deno.env.get("WA_SEND_HEADER_NAME") ?? "Authorization") || "Authorization";
const HVALUE = cleanVal(Deno.env.get("WA_SEND_HEADER_VALUE") ?? "");
// Office location (pin) for the "Send location" button. Optional secrets: OFFICE_LAT, OFFICE_LNG, OFFICE_NAME, OFFICE_ADDRESS
const OFF_LAT = Number(Deno.env.get("OFFICE_LAT") ?? "45.5497932");
const OFF_LNG = Number(Deno.env.get("OFFICE_LNG") ?? "10.1852779");
const OFF_NAME = Deno.env.get("OFFICE_NAME") ?? "AKAAL GROUP";
const OFF_ADDR = Deno.env.get("OFFICE_ADDRESS") ?? "Via Chiusure 21C, Brescia";
const CC = (Deno.env.get("WA_DEFAULT_CC") ?? "39").replace(/\D/g, "");   // default Italy +39

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, "content-type": "application/json" } });

function toNumber(raw: string): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if ((raw ?? "").trim().startsWith("00")) d = d.slice(2);
  else if (!(raw ?? "").trim().startsWith("+") && CC && d.length <= 11 && !d.startsWith(CC)) d = CC + d;
  return d;
}

// The gateway already checks the login token (Verify JWT = ON), so here we only READ who it belongs to. No extra round-trip to the auth server.
function userIdOf(req: Request): string | null {
  try {
    const tok = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const j = JSON.parse(atob(b + "=".repeat((4 - b.length % 4) % 4)));
    if (j?.role !== "authenticated" || !j?.sub) return null;
    if (j.exp && j.exp * 1000 < Date.now()) return null;
    return String(j.sub);
  } catch { return null; }
}
const sbAdmin = createClient(URL_, SRV);   // created once per warm instance, not on every message

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const t0 = Date.now(); const lap: string[] = [];
  const mark = (n: string) => lap.push(n + " " + (Date.now() - t0) + "ms");
  try {
    const uid = userIdOf(req);
    if (!uid) return reply({ ok: false, error: "Please log in again." });
    const sb = sbAdmin;

    const { lead_id, text, path, kind, filename, loc, mime, reply_to, react, template } = await req.json();
    const isLoc = loc === "office";
    const msg = String(text ?? "").trim();
    const isFile = !!path && (kind === "image" || kind === "document" || kind === "audio" || kind === "video");
    const isReact = !!react?.wa_id;                       // emoji reaction on a message
    const isTpl = !!template?.name;                       // approved template (works outside the 24-hour window)
    const replyTo = /^[A-Za-z0-9=_.:+-]{6,200}$/.test(String(reply_to ?? "")) ? String(reply_to) : "";
    const fileMime = /^[a-z]+\/[a-z0-9.+-]{2,120}$/i.test(String(mime ?? "")) ? String(mime).toLowerCase() : "";
    if (!lead_id || (!msg && !isFile && !isLoc && !isReact && !isTpl) || msg.length > 4000) return reply({ ok: false, error: "Write a message first." });
    if (isFile && (!String(path).startsWith("wa/" + lead_id + "/") || String(path).includes(".."))) return reply({ ok: false, error: "Invalid file." });
    if (isPlaceholder(HVALUE)) return reply({ ok: false, error: "The WhatsApp key in WA_SEND_HEADER_VALUE is still the example text (YOUR_KEY). Put the real DualHook key there." });
    if (!SEND_URL || !HVALUE) return reply({ ok: false, error: "WhatsApp sending is not set up yet. Ask the admin to add the send secrets." });

    // all the checks at the same time (before: one after the other)
    const [profR, leadR, lastR, signR] = await Promise.all([
      sb.from("profiles").select("active").eq("id", uid).maybeSingle(),
      sb.from("leads").select("id,data").eq("id", lead_id).maybeSingle(),
      sb.from("wa_inbox").select("phone,at").eq("direction", "in").eq("lead_id", lead_id).order("at", { ascending: false }).limit(1).maybeSingle(),
      isFile ? sb.storage.from("screenshots").createSignedUrl(path, 900) : Promise.resolve(null),
    ]);
    mark("checks");
    if (profR.error) console.error("profile check", profR.error.message);
    if (!profR.data?.active) return reply({ ok: false, error: "Your account is not active." });
    const lead = leadR.data;
    if (!lead) return reply({ ok: false, error: "Lead not found." });
    const last10 = String(lead.data?.phone ?? "").replace(/\D/g, "").slice(-10);
    if (last10.length < 6) return reply({ ok: false, error: "This lead has no phone number." });

    // the client must have written to us in the last 24 hours (WhatsApp rule for free-text replies)
    let last = lastR.data;
    if (!last) {   // rare: the message was saved on another lead with the same phone number
      const r2 = await sb.from("wa_inbox").select("phone,at").eq("direction", "in").like("phone", "%" + last10).order("at", { ascending: false }).limit(1).maybeSingle();
      last = r2.data;
    }
    if (!last && !isTpl) return reply({ ok: false, error: "This client has not written on WhatsApp yet. Send an approved template, or the first message from the WhatsApp app." });
    if (!isTpl && Date.now() - Date.parse(last.at) > 24 * 3600 * 1000)
      return reply({ ok: false, error: "More than 24 hours since the client's last message. Reply from the WhatsApp app on your phone." });
    const to = last?.phone || toNumber(String(lead.data?.phone ?? ""));

    let payload: any = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body: msg } };
    let saved = msg;
    if (isReact) payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "reaction", reaction: { message_id: String(react.wa_id), emoji: String(react.emoji ?? "") } };
    if (isTpl) {
      const params = Array.isArray(template.params) ? template.params.map((x: unknown) => String(x ?? "").slice(0, 600)).filter((x: string) => x) : [];
      payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "template",
        template: { name: String(template.name).replace(/[^a-z0-9_]/gi, "").slice(0, 80), language: { code: String(template.lang || "en_US").replace(/[^A-Za-z_]/g, "").slice(0, 10) },
          ...(params.length ? { components: [{ type: "body", parameters: params.map((t: string) => ({ type: "text", text: t })) }] } : {}) } };
      saved = "[Template] " + String(template.name) + (params.length ? ": " + params.join(" | ") : "");
    }
    if (isLoc) {
      payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "location", location: { latitude: OFF_LAT, longitude: OFF_LNG, name: OFF_NAME, ...(OFF_ADDR ? { address: OFF_ADDR } : {}) } };
      saved = "\u{1F4CD} Location: " + OFF_NAME + (OFF_ADDR ? ", " + OFF_ADDR : "") + "\nhttps://www.google.com/maps?q=" + OFF_LAT + "," + OFF_LNG;
    }
    if (isFile) {
      const su = signR?.data; const se = signR?.error;
      if (se || !su?.signedUrl) { console.error("sign", se?.message); return reply({ ok: false, error: "Could not read the uploaded file." }); }
      const fname = String(filename ?? "file").slice(0, 120);
      if (kind === "audio") { payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "audio", audio: { link: su.signedUrl }, ...(replyTo ? { context: { message_id: replyTo } } : {}) }; saved = "[Voice]"; }
      else if (kind === "video") { payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "video", video: { link: su.signedUrl, ...(msg ? { caption: msg } : {}) }, ...(replyTo ? { context: { message_id: replyTo } } : {}) }; saved = "[Video]" + (msg ? " " + msg : ""); }
      else if (kind === "image") { payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "image", image: { link: su.signedUrl, ...(msg ? { caption: msg } : {}) } }; saved = "[Photo]" + (msg ? " " + msg : ""); }
      else { payload = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "document", document: { link: su.signedUrl, filename: fname, ...(msg ? { caption: msg } : {}) } }; saved = "[PDF] " + fname + (msg ? " - " + msg : ""); }
    }
    if (replyTo && !isReact && !isTpl) payload.context = { message_id: replyTo };       // quoted reply (works for text, photo, PDF, voice, video, location)
    const tSend = Date.now();
    const r = await fetch(SEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", [HNAME]: HVALUE },
      body: JSON.stringify(payload),
    });
    const raw = await r.text();
    mark("provider " + (Date.now() - tSend) + "ms");
    let j: any = {}; try { j = JSON.parse(raw); } catch { /* not json */ }
    if (!r.ok) { console.error("send failed", r.status, raw.slice(0, 500)); return reply({ ok: false, error: j?.error?.message ?? j?.message ?? ("Provider said " + r.status) }); }

    // Some providers answer HTTP 200 even when they did NOT accept the message. Only call it sent if we got a message id / success flag.
    const pid = j?.messages?.[0]?.id ?? j?.message_id ?? j?.id ?? j?.data?.id ?? j?.data?.messages?.[0]?.id;
    const okFlag = j?.success === true || j?.status === "success" || j?.status === "sent" || j?.status === "accepted";
    if (!pid && !okFlag) {
      console.error("send not accepted", r.status, raw.slice(0, 500));
      return reply({ ok: false, error: "Provider did not confirm the message. It said: " + (j?.error?.message ?? j?.message ?? j?.error ?? raw).toString().slice(0, 200) });
    }
    if (isReact) {                                         // a reaction is a badge on the original message, not a new chat line
      const rr = await sb.rpc("wa_react", { p_target: String(react.wa_id), p_dir: "out", p_emoji: String(react.emoji ?? "") });
      if (rr.error) console.error("wa_react", rr.error.message);
      return reply({ ok: true, reacted: true });
    }
    const id = pid ?? ("crm-" + crypto.randomUUID());
    // saving the copy in the chat happens AFTER we answer the browser (the browser already shows the message)
    const save = (async () => {
      const { error } = await sb.rpc("wa_ingest", { p_wa_id: id, p_phone: to, p_name: "", p_text: isFile ? msg : saved, p_dir: "out", p_by: uid, p_kind: isFile ? String(kind) : "text",
        p_media: isFile ? { path, type: String(kind), mime: fileMime || (kind === "image" ? "image/jpeg" : kind === "audio" ? "audio/mpeg" : kind === "video" ? "video/mp4" : "application/pdf"), name: String(filename ?? "").slice(0, 120) } : null,
        p_recv: new Date(t0).toISOString() });
      if (error) console.error("wa_ingest", error.message);
      else { const mr = await sb.rpc("wa_set_meta", { p_wa_id: id, p_type: isTpl ? "template" : String(payload.type), p_reply_to: replyTo, p_raw: null }); if (mr.error) console.error("wa_set_meta", mr.error.message); }
      console.log("[lat] send saved", id, (Date.now() - t0) + "ms");
    })().catch((e) => console.error("save", String(e)));
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(save); else await save;
    mark("answer");
    console.log("[lat] send " + lap.join(" | "));
    return reply({ ok: true, id });
  } catch (e) {
    console.error("whatsapp-send", String(e));
    return reply({ ok: false, error: "Send failed: " + String((e as Error)?.message ?? e).slice(0, 160) });
  }
});
