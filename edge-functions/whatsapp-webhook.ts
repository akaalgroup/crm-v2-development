// Supabase Edge Function: whatsapp-webhook
// Receives WhatsApp messages (Meta Cloud API format; 360dialog, Wati, Twilio-Meta and others forward the same shape)
// and saves each one as a note on the client's lead.
// Secret needed: WA_WEBHOOK_KEY (any long random text). Optional: WA_APP_SECRET. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY exist automatically.
// A POST is accepted if ANY of these is true: ?key=KEY in the URL, /KEY at the end of the URL path, header x-webhook-key: KEY (or Authorization: Bearer KEY), or a valid Meta X-Hub-Signature-256 (needs WA_APP_SECRET).
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const KEY = Deno.env.get("WA_WEBHOOK_KEY") ?? "";
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? ""; // optional: Meta App Secret, lets Meta sign each message instead of using the key
// Optional AI fallback for the automatic stage sorting: set ANTHROPIC_API_KEY (and optionally AI_MODEL). Without it, unclear messages simply get the orange "Needs review" tag.
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const INTENT_ON = (Deno.env.get("AI_INTENT") ?? "on").trim().toLowerCase() !== "off";   // ONE-LINE SWITCH: set the secret AI_INTENT=off (or change "on" to "off" here) to stop the intent tags
const AI_MODEL = (Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5").trim();
console.log("AI key present:", AI_KEY.length > 0, "model:", AI_MODEL);

// ---- Incoming photos / PDFs: download from the provider, save in the private Storage bucket "screenshots" (folder wa/in/) ----
// Secrets for this (Edge Functions -> Secrets). If WA_MEDIA_TOKEN is not set, media is not downloaded and the chat shows a plain text line, like before.
//   WA_MEDIA_TOKEN         the WhatsApp / provider access token that is allowed to download media
//   WA_MEDIA_URL           (optional) lookup address, {id} is replaced by the media id. Default: https://graph.facebook.com/v21.0/{id}  (change it if DualHook gives another media endpoint)
//   WA_MEDIA_HEADER_NAME   (optional) default Authorization        WA_MEDIA_HEADER_VALUE (optional) default "Bearer <WA_MEDIA_TOKEN>"

// Secrets are often pasted with extra text (a whole curl example, quotes, line breaks). Clean them so one bad paste does not break everything.
function cleanVal(v: string): string {
  let s = (v ?? "").trim();
  const m = s.match(/Bearer\s+([^\s"'\\]+)/i);
  if (/curl|-H\s|\\\s*$/m.test(s) && m) s = "Bearer " + m[1];
  return s.split(/["'\\\r\n]/)[0].trim();
}
function cleanUrl(v: string): string { const m = (v ?? "").match(/https?:\/\/[^\s"'\\]+/); return m ? m[0] : (v ?? "").trim(); }
const isPlaceholder = (s: string) => /YOUR[_-]?KEY|xxxx|<.*>/i.test(s);

const MEDIA_TOKEN = cleanVal(Deno.env.get("WA_MEDIA_TOKEN") ?? "").replace(/^Bearer\s+/i, "");
const MEDIA_URL = cleanUrl(Deno.env.get("WA_MEDIA_URL") ?? "https://graph.facebook.com/v21.0/{id}");
const MEDIA_HNAME = Deno.env.get("WA_MEDIA_HEADER_NAME") ?? "Authorization";
const MEDIA_HVALUE = cleanVal(Deno.env.get("WA_MEDIA_HEADER_VALUE") ?? "") || (MEDIA_TOKEN ? "Bearer " + MEDIA_TOKEN : "");
const BUCKET = "screenshots";
const MAX_BYTES = 20 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf",
  "audio/ogg": "ogg", "audio/opus": "ogg", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr", "audio/webm": "webm", "audio/x-m4a": "m4a", "audio/wav": "wav",
  "video/mp4": "mp4", "video/3gpp": "3gp", "video/quicktime": "mov", "video/webm": "webm" };

type Media = { path: string; type: "image" | "document" | "audio" | "video" | "sticker"; mime: string; name: string; bytes?: Uint8Array };

async function tfetch(u: string, init: RequestInit = {}, ms = 15000): Promise<Response> {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(u, { ...init, signal: ctl.signal }); } finally { clearTimeout(to); }
}

// Returns the saved file info, or null if anything fails (the message is still saved as text, nothing breaks).
async function saveMedia(m: any): Promise<Media | null> {
  const type = (["image", "document", "audio", "video", "sticker"].includes(m?.type) ? m.type : "") as "image" | "document" | "audio" | "video" | "sticker" | "";
  if (!type) return null;
  const obj = m[type] ?? {};
  try {
    const hdr: Record<string, string> = MEDIA_HVALUE ? { [MEDIA_HNAME]: MEDIA_HVALUE } : {};
    let mime = String(obj.mime_type ?? "").toLowerCase().split(";")[0].trim();   // "audio/ogg; codecs=opus" -> "audio/ogg"
    let bytes: Uint8Array | null = null;
    const direct: string = obj.link ?? obj.url ?? "";
    const explicit = !!(Deno.env.get("WA_MEDIA_URL") ?? "").trim();      // WA_MEDIA_URL set = ask the provider's own API first
    let link: string = explicit && obj.id ? "" : direct;
    if (!link) {
      if (!obj.id || !MEDIA_HVALUE) { console.log("media: no download address and no WA_MEDIA_TOKEN, skipped"); return null; }
      const lu = MEDIA_URL.replace("{id}", encodeURIComponent(obj.id));
      const r = await tfetch(lu, { headers: hdr });
      if (!r.ok) {
        console.error("media lookup", r.status, (await r.text()).slice(0, 300), lu.split("?")[0]);
        if (!direct) return null;
        link = direct;                                   // lookup failed: fall back to the link inside the webhook
      } else if ((r.headers.get("content-type") ?? "").includes("json")) {
        const j = await r.json();
        link = j?.url ?? j?.link ?? j?.data?.url ?? "";
        mime = mime || String(j?.mime_type ?? "").toLowerCase().split(";")[0].trim();
        if (!link) { console.error("media lookup had no url", JSON.stringify(j).slice(0, 300)); if (!direct) return null; link = direct; }
        else console.log("media lookup ok, got link");
      } else {                                           // some providers answer the lookup with the file itself
        bytes = new Uint8Array(await r.arrayBuffer());
        mime = mime || (r.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
      }
    }
    if (!bytes) {
      // A direct link from the provider is often already signed: try it with no key first, then with the key.
      let host = ""; try { host = new URL(link).host; } catch { /* ignore */ }
      let r2 = await tfetch(link, {}, 30000);
      if (!r2.ok && MEDIA_HVALUE) { console.log("media link without key", r2.status, host, "- retrying with key"); r2 = await tfetch(link, { headers: hdr }, 30000); }
      if (!r2.ok) { console.error("media download", r2.status, host, "fields:", Object.keys(obj).join(",")); return null; }
      if (Number(r2.headers.get("content-length") ?? 0) > MAX_BYTES) { console.error("media too large"); return null; }
      bytes = new Uint8Array(await r2.arrayBuffer());
      mime = mime || (r2.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
    }
    if (!bytes.length || bytes.length > MAX_BYTES) { console.error("media size", bytes.length); return null; }
    const fname = String(obj.filename ?? "").replace(/[\\/\r\n]+/g, "_").slice(0, 120);
    const ext = EXT[mime] ?? (fname.includes(".") ? fname.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) : "") ?? "";
    const path = "wa/in/" + String(m.id).replace(/[^A-Za-z0-9_.-]/g, "_") + "." + (ext || (type === "image" ? "jpg" : type === "audio" ? "ogg" : type === "video" ? "mp4" : type === "sticker" ? "webp" : "bin"));
    if (!mime) mime = type === "image" ? "image/jpeg" : type === "audio" ? "audio/ogg" : type === "video" ? "video/mp4" : type === "sticker" ? "image/webp" : "application/octet-stream";
    const up = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
    if (up.error) { console.error("media upload", up.error.message); return null; }
    return { path, type, mime, bytes, name: fname || (type === "image" ? "photo." + (ext || "jpg") : type === "audio" ? "voice-message." + (ext || "ogg") : type === "video" ? "video." + (ext || "mp4") : type === "sticker" ? "sticker.webp" : "document." + (ext || "bin")) };
  } catch (e) { console.error("media fail", String(e)); return null; }
}

// ---- AI looks INSIDE a photo / PDF the client sent: payment proof, or passport / ID / residence permit / visa ----
function b64(u: Uint8Array): string { let s = ""; const C = 0x8000; for (let i = 0; i < u.length; i += C) s += String.fromCharCode(...u.subarray(i, i + C)); return btoa(s); }
async function aiVision(file: Media, caption: string): Promise<Record<string, unknown> | null> {
  if (!AI_KEY || !file.bytes) return null;
  const isPdf = file.mime === "application/pdf";
  const isImg = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mime);
  if (!isPdf && !isImg) return null;
  if (file.bytes.length > (isPdf ? 20e6 : 4.5e6)) { console.log("vision: file too big, skipped", file.bytes.length); return null; }
  const sys = "You look at ONE file (photo, screenshot or PDF) sent on WhatsApp by a client of an air-ticket travel agency in Italy. " +
    "Reply with JSON only, no other text: {\"kind\":\"payment|identity|other\",\"confidence\":\"high|medium|low\",\"doc_type\":\"passport|id_card|residence_permit|visa|other|null\"," +
    "\"passengers\":[{\"surname\":\"\",\"given_names\":\"\",\"doc_number\":\"\",\"dob\":\"YYYY-MM-DD\",\"expiry\":\"YYYY-MM-DD\"}],\"amount\":\"...\",\"currency\":\"...\",\"reference\":\"...\",\"date\":\"...\",\"beneficiary_name\":\"...\",\"beneficiary_iban\":\"...\",\"beneficiary_bank\":\"...\",\"provider\":\"...\",\"payer_name\":\"...\",\"legibility\":\"clear|partly|poor\"}. " +
    "kind=payment: a bank transfer / bonifico, payment receipt, banking-app screenshot (also UPI, NEFT, IMPS, Western Union, PayPal) or transaction confirmation. Fill amount (digits as printed), currency (ISO code like EUR or INR), " +
    "reference (transaction id / CRO / TRN / reference number as printed, else null) and date (as printed, with the year). " +
    "Also for kind=payment: beneficiary_name = the company or person who RECEIVED the money (Beneficiario / Intestatario / Pay to), beneficiary_iban = the IBAN of the RECEIVER exactly as printed without spaces (null if not shown), " +
    "beneficiary_bank = name of the RECEIVER's bank (Denominazione della banca / banca destinataria), else null. provider = the payment SYSTEM when the proof comes from a money-transfer service or payment app (for example Western Union, MoneyGram, Ria, WorldRemit, Postepay, PayPal, Satispay; look at the logo and the title), else null for a normal bank transfer. payer_name = who SENT the money (Ordinante / Mittente / From), else null. Never confuse payer and beneficiary. " +
    "amount = the money that reaches the beneficiary (Importo), NOT the total including bank fees (Commissioni / Totale). " +
    "legibility (payment only) = how well you can read the amount, date and receiver: clear, partly (blurry, cropped, glare, handwritten, several amounts) or poor. Be strict: if you doubt a digit, say partly. " +
    "kind=identity: passport data page, ID card, residence permit (Permesso di Soggiorno) or visa. Fill doc_type and passengers = one entry per person / document you can see: surname, given_names and doc_number exactly as printed " +
    "(if the two machine-readable MRZ lines at the bottom are visible, use them to confirm spelling and number), dob and expiry as YYYY-MM-DD. Use null for anything you cannot read - never guess. " +
    "Do not output any other personal data (address, parents, personal number). " +
    "kind=other: anything else (selfie, ticket, itinerary, screenshot of chat, random picture). Use confidence low if you are not sure. Unused fields = null.";
  const block = isPdf
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64(file.bytes) } }
    : { type: "image", source: { type: "base64", media_type: file.mime, data: b64(file.bytes) } };
  try {
    const call = async (off: boolean) => {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
      try {
        return await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST", signal: ctl.signal,
          headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: AI_MODEL, max_tokens: 1500, ...(off ? { thinking: { type: "disabled" } } : {}), system: sys, messages: [{ role: "user", content: [block, { type: "text", text: "Caption written by the client: " + (caption || "(none)") }] }] }),
        });
      } finally { clearTimeout(to); }
    };
    let r = await call(true);
    if (r.status === 400) r = await call(false);
    if (!r.ok) { aiErr = "vision http " + r.status; console.error("vision http", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = await r.json();
    const txt = (Array.isArray(j?.content) ? j.content : []).filter((x: { type?: string; text?: string }) => x?.type === "text" || typeof x?.text === "string").map((x: { text?: string }) => String(x.text ?? "")).join("\n");
    const m = txt.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) { aiErr = "vision fail " + String(e).slice(0, 100); console.error("vision fail", String(e)); return null; }
}

// Intent tag for every incoming client text (Air Suvidha / refund / date change / name-SSR / visa / package / new booking). Returns { category, confidence 0..1, reason } or null. Never throws.
const INTENT_CATS = ["air_suvidha_e_arrival", "refund_request", "date_reissue_change", "name_ssr_request", "visa_evisa_request", "tour_package_inquiry", "new_booking_inquiry", "general_other"];
async function aiIntent(text: string, history: string[]): Promise<{ category: string; confidence: number; reason: string } | null> {
  if (!AI_KEY) return null;
  const sys = `You are a WhatsApp CRM intent classification and auto-routing assistant for a travel agency handling flight bookings (VFR, leisure, corporate), post-ticketing services, visas/e-visas, entry forms, and tour packages.

Analyze the incoming customer message(s) (including recent conversation context in English, Hindi, Hinglish, or Punjabi) and classify the primary intent into EXACTLY ONE of the following categories:

1. air_suvidha_e_arrival: requests or questions about Air Suvidha, E-Arrival forms/cards, entry declarations, health/travel forms, or pre-departure arrival formalities. Examples: "air suvidha bharna hai", "e arrival form", "arrival card chahida".
2. refund_request: ticket cancellation, refund status, refund amount/rules, non-refundable fare queries, or void/refund follow-ups. Examples: "ticket cancel karna hai", "refund kab aayega", "refund status".
3. date_reissue_change: date change, flight rescheduling, changing travel dates, route change, or fare difference for an existing booking. Examples: "date change karni hai", "flight reschedule", "wapsi ki date aage karni hai".
4. name_ssr_request: name spelling correction, seat selection, special service requests (wheelchair/meal/SSR), extra baggage, or infant add-on on an existing ticket. Examples: "naam galat hai", "seat chahiye", "wheelchair request", "extra baggage".
5. visa_evisa_request: visa, e-visa, tourist/visitor visa, embassy/consulate requirements, document checklists, visa fees, or visa application status. Examples: "visa lagwana hai", "e visa chahiye", "dubai visa documents", "visa status".
6. tour_package_inquiry: holiday/tour packages, itineraries, hotel + transport/sightseeing combos, family/honeymoon/group trips, or destination package quotes (where the user wants a package rather than a standalone point-to-point flight). Examples: "dubai tour package", "honeymoon package", "hotel te gaddi da package", "family trip plan".
7. new_booking_inquiry: fresh air ticket quotes, flight availability, fare comparisons, or new travel bookings (one-way, round-trip, multi-city) not covered by the categories above. Examples: "ticket ka rate kya hai", "italy to delhi flight", "fare chahida".
8. general_other: greetings only ("hello", "hi", "sat sri akal"), payment receipts/proofs without a clear new request, unclear fragments, or general chitchat.

Rules:
- Always consider the last few messages together if the user splits a request across multiple messages (e.g., asking for Air Suvidha in one message and E-Arrival in the next).
- If a message mentions both a tour package and visa/flight as part of a holiday trip, prioritize tour_package_inquiry unless the user specifically asks about visa rules/documents/status (visa_evisa_request) or standalone flight price (new_booking_inquiry).
- Output strictly valid JSON with no markdown backticks or extra commentary:
{"category": "<one_of_the_8_categories>", "confidence": <number between 0.0 and 1.0>, "reason": "<brief 1-line explanation>"}`;
  const user = "Recent conversation, newest first:\n" + history.map((h) => "- " + String(h).slice(0, 200)).join("\n") + "\n\nLatest customer message: " + String(text).slice(0, 600);
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: AI_MODEL, max_tokens: 150, system: sys, messages: [{ role: "user", content: user }] }),
    });
    clearTimeout(to);
    if (!r.ok) { console.error("intent http", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = await r.json();
    const m = String(j?.content?.[0]?.text ?? "").match(/\{[\s\S]*\}/);
    const o = m ? JSON.parse(m[0]) : null;
    if (!o || !INTENT_CATS.includes(String(o.category))) return null;
    const c = Number(o.confidence);
    return { category: String(o.category), confidence: isFinite(c) ? Math.max(0, Math.min(1, c)) : 0, reason: String(o.reason ?? "").slice(0, 160) };
  } catch (e) { console.error("intent fail", String(e)); return null; }
}

// Ask the AI to classify one unclear message. Returns strict JSON { category, confidence, reason } or null. Never throws.
let aiErr = "";
async function aiClassify(info: { stage: string; text: string; dir: string; history: string[] }): Promise<{ category: string; confidence: string; reason: string } | null> {
  if (!AI_KEY) return null;
  aiErr = "";
  const sys = "You classify WhatsApp chats of an air-ticket travel agency (English, Hindi, Punjabi, often written in Roman letters). " +
    "Reply with JSON only, no other text: {\"category\":\"follow_up|ticket_issue|payment_receipt|flight_change|new_inquiry|needs_review\",\"confidence\":\"high|medium|low\",\"reason\":\"max 15 words\"}. " +
    "follow_up = a fare was quoted and client is asking details or still considering. ticket_issue = client accepted the fare and wants the ticket booked/issued. " +
    "payment_receipt = client says payment is made or sent a payment proof. flight_change = date/time change, reschedule, cancellation, refund, name correction on an existing booking. " +
    "new_inquiry = fresh fare/route question or general chat. needs_review = you cannot tell. Use confidence low if unsure.";
  const user = "Current stage: " + info.stage + "\nLatest message (" + (info.dir === "in" ? "from client" : "from staff") + "): " + info.text +
    "\nRecent chat, newest first:\n" + info.history.map((h) => "- " + String(h).slice(0, 200)).join("\n");
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: ctl.signal,
      headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: AI_MODEL, max_tokens: 150, system: sys, messages: [{ role: "user", content: user }] }),
    });
    clearTimeout(to);
    if (!r.ok) { aiErr = "AI http " + r.status; console.error("ai http", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = await r.json();
    const txt = String(j?.content?.[0]?.text ?? "");
    const m = txt.match(/\{[\s\S]*\}/);
    const o = m ? JSON.parse(m[0]) : null;
    if (!o || typeof o.category !== "string") return null;
    return { category: o.category, confidence: String(o.confidence ?? "low"), reason: String(o.reason ?? "").slice(0, 160) };
  } catch (e) { aiErr = "AI fail " + String(e).slice(0, 100); console.error("ai fail", String(e)); return null; }
}

// A message edited (or deleted) in WhatsApp arrives as its own event that points to the original message
function editInfo(m: any): { orig: string; text: string; deleted: boolean } | null {
  if (m?.type === "edit" || m?.edit) {
    const e = m.edit ?? {}; const inner = e.message ?? e;
    const text = inner?.text?.body ?? inner?.caption ?? inner?.image?.caption ?? inner?.document?.caption ?? e?.text?.body ?? e?.caption ?? "";
    return { orig: String(e.original_message_id ?? e.original_id ?? m?.context?.id ?? ""), text: String(text), deleted: false };
  }
  if (m?.type === "revoke" || m?.revoke) {
    const r = m.revoke ?? {};
    return { orig: String(r.original_message_id ?? r.original_id ?? m?.context?.id ?? ""), text: "", deleted: true };
  }
  return null;
}
// raw WhatsApp JSON kept for inspection (never for plain text / photo / PDF / voice); too big = a short note instead of broken JSON
function rawOf(m: any): any {
  if (!m || ["text", "image", "document", "audio"].includes(String(m.type))) return null;
  try { const t = JSON.stringify(m); return t.length > 20000 ? { type: m.type, truncated: true } : JSON.parse(t); } catch { return { type: String(m.type ?? "") }; }
}
const UNSUPPORTED = (t: string) => "[Unsupported WhatsApp Message: " + (t || "unknown") + "]";
function textOf(m: any): string {
  if (m?.type === "location" && m?.location?.latitude != null && m?.location?.longitude != null) {
    const L = m.location, nm = [L.name, L.address].filter(Boolean).join(", ");
    return "\u{1F4CD} Location" + (nm ? ": " + nm : "") + "\nhttps://www.google.com/maps?q=" + L.latitude + "," + L.longitude;
  }
  if (m?.type === "contacts" && Array.isArray(m.contacts) && m.contacts.length) {      // one line per contact: name + numbers
    return m.contacts.map((c: any) => "\u{1F464} Contact: " + (c?.name?.formatted_name ?? [c?.name?.first_name, c?.name?.last_name].filter(Boolean).join(" ") ?? "") +
      (Array.isArray(c?.phones) && c.phones.length ? " \u00b7 " + c.phones.map((p: any) => p?.phone ?? p?.wa_id).filter(Boolean).join(", ") : "")).join("\n");
  }
  if (m?.type === "interactive" || m?.type === "button") {                              // the option the client picked
    const i = m?.interactive ?? {};
    const t = m?.button?.text ?? i?.button_reply?.title ?? (i?.list_reply?.title ? i.list_reply.title + (i.list_reply.description ? " - " + i.list_reply.description : "") : "");
    return t ? "\u2705 " + t : UNSUPPORTED(m.type + (i?.type ? "/" + i.type : ""));
  }
  if (m?.type === "video") return m?.video?.caption ?? "\u{1F3AC} Video";
  if (m?.type === "sticker") return "\u{1F3F7} Sticker";
  if (m?.type === "audio" || m?.type === "voice") return "";                       // voice note: the file is attached separately, never an "unsupported" line
  return m?.text?.body ?? m?.image?.caption ?? m?.document?.caption ?? UNSUPPORTED(String(m?.type ?? "unknown"));
}
const isMedia = (m: any) => ["image", "document", "audio", "video", "sticker"].includes(m?.type);
// text to store: for a photo/PDF we keep only the caption (empty = no caption); the file itself is saved separately
const captionOf = (m: any) => String(m?.[m?.type]?.caption ?? "") || (m?.type === "video" ? "\u{1F3AC} Video" : m?.type === "sticker" ? "\u{1F3F7} Sticker" : "");   // video/sticker: a placeholder line the chat hides


async function validSig(raw: string, sig: string): Promise<boolean> {
  if (!APP_SECRET || !sig.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)));
  const hex = Array.from(mac).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === sig.slice(7);
}

Deno.serve(async (req: Request) => {
  const tRecv = Date.now();
  const url = new URL(req.url);
  console.log("hit", req.method, url.pathname, "has_key=" + url.searchParams.has("key"), "has_sig=" + req.headers.has("x-hub-signature-256"));
  if (!KEY) return new Response("WA_WEBHOOK_KEY is not set", { status: 500 });

  if (req.method === "GET") {   // Meta / provider verification
    const tokenOk = url.searchParams.get("hub.verify_token") === KEY
      || url.searchParams.get("key") === KEY
      || url.pathname.split("/").filter(Boolean).pop() === KEY;
    if (!tokenOk) console.log("verify rejected: token in the form or the URL does not match WA_WEBHOOK_KEY");
    const ok = url.searchParams.get("hub.mode") === "subscribe" && tokenOk;
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("forbidden", { status: 403 });
  }

  const raw = await req.text();
  const auth = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const okKey = url.searchParams.get("key") === KEY
    || url.pathname.split("/").filter(Boolean).pop() === KEY
    || req.headers.get("x-webhook-key") === KEY
    || auth === KEY;
  if (!okKey && !(await validSig(raw, req.headers.get("x-hub-signature-256") ?? ""))) {
    console.log("rejected: no valid key or signature in this request");
    return new Response("forbidden", { status: 403 });
  }

  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  console.log("payload", raw.slice(0, 1500));

  let saved = 0;
  const background: Promise<unknown>[] = [];           // slow work (photo download, AI) runs AFTER the answer is sent, it never delays saving a message
  const recvIso = new Date(tRecv).toISOString();
  for (const entry of body?.entry ?? []) {
    for (const ch of entry?.changes ?? []) {
      const v = ch?.value ?? {};
      const names: Record<string, string> = {};
      for (const c of v.contacts ?? []) names[c.wa_id] = c?.profile?.name ?? "";
      // ticks: the provider tells us when a message is delivered / read
      for (const s of v.statuses ?? []) {
        if (!s?.id || !s?.status) continue;
        background.push(Promise.resolve(sb.rpc("wa_set_status", { p_wa_id: s.id, p_status: String(s.status) })).then((r: any) => {
          if (r?.error) console.error("wa_set_status", r.error.message); else console.log("[lat] status", s.status, s.id);
        }).catch((e: unknown) => console.error("status", String(e))));
        // automatic "thanks for calling" template after a Zadarma call: delivered/read -> tag "WhatsApp Active", failed 131026 -> "No WhatsApp (Call Only)"
        background.push(Promise.resolve(sb.rpc("zd_wa_status", { p_wa_id: s.id, p_status: String(s.status), p_code: s?.errors?.[0]?.code != null ? String(s.errors[0].code) : null })).then((r: any) => {
          if (r?.error && !/zd_wa_status/.test(r.error.message)) console.error("zd_wa_status", r.error.message);   // silent until zadarma-calls-setup.sql is run
        }).catch(() => {}));
      }
      const jobs: { id: string; phone: string; name: string; text: string; dir: string; kind: string; raw?: any }[] = [];
      const reactions: { target: string; dir: string; emoji: string }[] = [];
      for (const m of v.messages ?? []) if (m?.type === "reaction") reactions.push({ target: String(m?.reaction?.message_id ?? ""), dir: "in", emoji: String(m?.reaction?.emoji ?? "") });
      for (const m of v.message_echoes ?? []) if (m?.type === "reaction") reactions.push({ target: String(m?.reaction?.message_id ?? ""), dir: "out", emoji: String(m?.reaction?.emoji ?? "") });
      for (const rc of reactions) {                      // a reaction is a badge on the original message, not a new chat line
        const rr = await sb.rpc("wa_react", { p_target: rc.target, p_dir: rc.dir, p_emoji: rc.emoji });
        console.log("[lat] reaction", rc.dir, rc.target, rr.error ? "error: " + rr.error.message : String(rr.data ?? ""));
      }
      for (const m of v.messages ?? []) if (m?.type !== "reaction") jobs.push({ id: m.id, phone: m.from, name: names[m.from] ?? "", text: textOf(m), dir: "in", kind: String(m.type ?? "text"), raw: m });
      for (const m of v.message_echoes ?? []) if (m?.type !== "reaction") jobs.push({ id: m.id, phone: m.to, name: "", text: textOf(m), dir: "out", kind: String(m.type ?? "text"), raw: m });
      for (const j of jobs) {
        const ed = editInfo(j.raw);
        if (ed) {
          console.log("[lat] edit event", JSON.stringify(j.raw).slice(0, 400));
          let done = false;
          if (ed.orig) {
            const er = await sb.rpc("wa_edit_message", { p_orig: ed.orig, p_text: ed.text, p_deleted: ed.deleted });
            if (er.error) console.error("wa_edit_message", er.error.message); else done = er.data === "edited";
          }
          if (done || ed.deleted || !ed.text) continue;       // original updated in place; nothing new to add
          j.text = ed.text; j.kind = "text"; j.raw = { ...j.raw, type: "text" };   // original not found: show the new text as a normal message
        }
        const media = isMedia(j.raw);
        const provTs = Number(j.raw?.timestamp ?? 0);
        const provIso = provTs > 1e9 ? new Date(provTs * 1000).toISOString() : null;
        // 1) SAVE FIRST. A photo / PDF / voice note is saved as "loading" right now and its file is attached in the background.
        const t1 = Date.now();
        const { data: lid, error } = await sb.rpc("wa_ingest", {
          p_wa_id: j.id, p_phone: j.phone, p_name: j.name, p_text: media ? captionOf(j.raw) : j.text, p_dir: j.dir, p_kind: j.kind,
          p_media: media ? { type: j.raw.type, pending: true, name: String(j.raw?.[j.raw.type]?.filename ?? "").slice(0, 120) } : null,
          p_recv: recvIso, p_prov: provIso,
        });
        if (error) { console.error("wa_ingest", error.message); continue; }
        if (!lid) continue;                                   // duplicate delivery / no lead for this number: nothing more to do
        saved++;
        // quoted reply (context.id), message type, and the raw JSON for anything that is not plain text / photo / PDF / voice (inspection of unsupported types)
        background.push(Promise.resolve(sb.rpc("wa_set_meta", { p_wa_id: j.id, p_type: String(j.raw?.type ?? j.kind ?? "text"), p_reply_to: String(j.raw?.context?.id ?? ""),
          p_raw: rawOf(j.raw) })).then((r: any) => { if (r?.error) console.error("wa_set_meta", r.error.message); }).catch((e: unknown) => console.error("meta", String(e))));
        console.log("[lat] saved", j.id, "| provider->webhook", provIso ? (tRecv - Date.parse(provIso)) + "ms" : "n/a", "| db insert", (Date.now() - t1) + "ms", "| webhook total so far", (Date.now() - tRecv) + "ms");
        // 2) the slow parts, in the background
        if (media) background.push((async () => {
          const t2 = Date.now();
          const saved_ = await saveMedia(j.raw);
          const { bytes, ...meta } = (saved_ ?? { type: j.raw.type, failed: true }) as Media & { failed?: boolean };
          const r = await sb.rpc("wa_attach_media", { p_wa_id: j.id, p_media: meta });
          if (r.error) console.error("wa_attach_media", r.error.message);
          console.log("[lat] media", j.id, saved_ ? "attached" : "failed", (Date.now() - t2) + "ms");
          // the AI reads the file itself (client files only; voice notes are not read)
          if (saved_ && bytes && j.dir === "in" && AI_KEY && (saved_.type === "image" || saved_.type === "document")) {
            const t3 = Date.now();
            const res = await aiVision({ ...saved_, bytes }, captionOf(j.raw));
            let out = aiErr || "no answer";
            if (res) { const ap = await sb.rpc("wa_media_result", { p_wa_id: j.id, p_res: res }); out = ap.error ? "apply error: " + ap.error.message : String(ap.data ?? ""); }
            // Payment Receipts folder (BPER / UniCredit / Other): only real payment proofs are saved, passports / tickets / photos are ignored
            if (res && String(res.kind) === "payment") { const pr = await sb.rpc("pr_record", { p_wa_id: j.id, p_res: res }); console.log("[lat] receipt", j.id, pr.error ? "error: " + pr.error.message : String(pr.data ?? "")); }
            console.log("[lat] vision", j.id, res ? String(res.kind) + "/" + String(res.confidence) : "-", "->", out, (Date.now() - t3) + "ms");
            await sb.rpc("ai_log_add", { p_wa_id: j.id, p_lead: null, p_name: "", p_stage: "", p_msg: "[" + saved_.type + "] " + (saved_.name ?? ""), p_cat: res ? "vision:" + String(res.kind) : null, p_conf: res ? String(res.confidence ?? "") : null, p_reason: res ? JSON.stringify({ doc: res.doc_type, amount: res.amount, cur: res.currency }).slice(0, 150) : null, p_result: out, p_src: "vision" });
          }
        })().catch((e) => console.error("media bg", String(e))));
        // unclear message? (the database tagged it "Needs review") -> ask the AI once; safe to repeat, the database ignores duplicates
        if (AI_KEY && !media) background.push((async () => {
          const { data: pend } = await sb.rpc("wa_ai_pending", { p_wa_id: j.id });
          if (!pend) return;
          const t3 = Date.now();
          const ans = await aiClassify({ stage: pend.stage, text: pend.text, dir: pend.dir, history: pend.history ?? [] });
          let res = aiErr || "no answer";
          if (ans) { const ap = await sb.rpc("wa_ai_apply", { p_wa_id: j.id, p_cat: ans.category, p_conf: ans.confidence, p_reason: ans.reason }); res = ap.error ? "apply error: " + ap.error.message : String(ap.data ?? ""); }
          console.log("[lat] ai", j.id, ans ? ans.category + "/" + ans.confidence : "-", "->", res, (Date.now() - t3) + "ms");
          await sb.rpc("ai_log_add", { p_wa_id: j.id, p_lead: pend.lead ?? null, p_name: pend.name ?? "", p_stage: pend.stage ?? "", p_msg: pend.text ?? "", p_cat: ans?.category ?? null, p_conf: ans?.confidence ?? null, p_reason: ans?.reason ?? null, p_result: res, p_src: "live" });
        })().catch((e) => console.error("ai step", String(e))));
        // intent tag (Air Suvidha, refund, date change, name/SSR, visa, package, new booking): only a badge on the lead, never a stage move
        if (INTENT_ON && AI_KEY && !media && j.dir === "in" && j.kind !== "reaction" && String(j.text ?? "").length >= 3 && (!provTs || Date.now() / 1000 - provTs < 900)) background.push((async () => {
          const { data: cx } = await sb.rpc("wa_ai_intent_ctx", { p_wa_id: j.id });
          if (!cx) return;
          const o = await aiIntent(String(cx.text ?? j.text), (cx.history ?? []) as string[]);
          if (o) { const r2 = await sb.rpc("wa_ai_intent_set", { p_wa_id: j.id, p_cat: o.category, p_conf: o.confidence, p_reason: o.reason }); console.log("[lat] intent", j.id, o.category, o.confidence, "->", r2.error ? r2.error.message : String(r2.data ?? "")); }
        })().catch((e) => console.error("intent step", String(e))));
      }
    }
  }
  // answer the provider NOW; Supabase keeps the function alive until the background work is done
  const work = Promise.allSettled(background);
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(work); else await work;
  console.log("[lat] answered", saved, "message(s) in", (Date.now() - tRecv) + "ms");
  return new Response(JSON.stringify({ ok: true, saved }), { headers: { "content-type": "application/json" } });
});
