// Vercel endpoint: /api/webhooks/zadarma  (the same code also answers on /api/zadarma-webhook)
// Paste this address in Zadarma: Settings -> API and integrations -> Notifications -> "Notification URL", tick ALL call events.
//   GET  ?zd_echo=xxxx  -> answers xxxx (Zadarma uses this once to check the address)
//   POST event          -> NOTIFY_START / INTERNAL / ANSWER / END / OUT_START / OUT_END / RECORD, checked with the "Signature" header.
//
// What happens when a call ENDS (NOTIFY_END / NOTIFY_OUT_END):
//   1. SQL zd_event(): phone -> E.164, call saved in call_logs, matched to the existing lead (last 10 digits, no duplicates)
//      or a NEW lead is created (badge "New Call Lead"), and one line is written in the client's chat.
//   2. SQL zd_wa_plan(): if this client has no WhatsApp thread yet -> send the approved WhatsApp template (DualHook via the Supabase function wa-template-send, or Meta directly if WHATSAPP_TOKEN is set).
//   3. Meta accepts and delivers -> tag "WhatsApp Active".   Meta says undeliverable (131026) -> tag "No WhatsApp (Call Only)".
// When the recording is ready (NOTIFY_RECORD): link saved in the chat, and if the call lasted > 15 s a 2-line AI summary is added.
const sb = require('./_sb');
const Z = require('./_zd');
const actions = require('./zadarma-actions');
let waitUntil = null; try { waitUntil = require('@vercel/functions').waitUntil; } catch (e) { /* package not installed: the summary is awaited before answering */ }

const GRAPH = 'https://graph.facebook.com/v21.0';
const TPL_NAME = () => String(process.env.ZD_WA_TEMPLATE || 'akaal_call_thanks').trim();
const TPL_LANG = () => String(process.env.ZD_WA_LANG || 'en').trim();
const TPL_TEXT = () => String(process.env.ZD_WA_TEXT || 'Sat Sri Akal ji! Thank you for calling Akaal Group. We are sharing your travel/ticket details with you here on WhatsApp.');
const MIN_SUMMARY_SECONDS = 15;

// ---- 2) automatic WhatsApp template -----------------------------------------------------------------------------
async function sendTemplate(cid, plan) {
  const TOKEN = process.env.WHATSAPP_TOKEN, PNID = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const result = (state, id, err) => sb.rpc('zd_wa_result', { p_cid: cid, p_wa_id: id || null, p_state: state, p_err: err || null });
  let g;
  try {
    if (TOKEN && PNID) {                // 1) Meta Cloud API directly
      const r = await fetch(GRAPH + '/' + PNID + '/messages', {
        method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: String(plan.to), type: 'template', template: { name: TPL_NAME(), language: { code: TPL_LANG() } } }),
      });
      const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { /* not json */ }
      g = { ok: r.ok, j, code: j.error && j.error.code, err: (j.error && (j.error.error_user_msg || j.error.message)) || (r.ok ? '' : t.slice(0, 200)) };
    } else {                            // 2) DualHook: the Supabase function wa-template-send uses the secrets the CRM already has there
      const r = await fetch(sb.URL_ + '/functions/v1/wa-template-send', {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', 'x-webhook-key': String(process.env.ZD_TPL_KEY || process.env.WA_WEBHOOK_KEY || '').trim() }, /^sb_/.test(sb.KEY) ? {} : { Authorization: 'Bearer ' + sb.KEY }),
        body: JSON.stringify({ to: String(plan.to), name: TPL_NAME(), lang: TPL_LANG() }),
      });
      const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { /* not json */ }
      if (r.status === 404) { await result('retry', null, 'Supabase function wa-template-send is not deployed (or add WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID in Vercel)'); return; }
      g = { ok: !!j.ok, j: j.ok ? { messages: [{ id: j.id }] } : {}, code: j.code, err: j.error || t.slice(0, 200) };
    }
  } catch (e) { await result('retry', null, 'Could not reach WhatsApp: ' + String(e && e.message || e)); return; }
  const id = g.j.messages && g.j.messages[0] && g.j.messages[0].id;
  if (g.ok && id) {
    // show it in the client's chat like any message sent from the CRM (ticks follow when Meta reports delivered / read)
    await sb.rpc('wa_ingest', { p_wa_id: id, p_phone: String(plan.to), p_name: '', p_text: TPL_TEXT(), p_dir: 'out', p_by: null, p_kind: 'text', p_media: null, p_recv: new Date().toISOString() });
    await result('pending', id);
    return;
  }
  if (Number(g.code) === 131026) { await result('none', null, 'Not on WhatsApp (131026)'); return; }      // landline / no WhatsApp: staff must call, not message
  await result('retry', null, 'Meta ' + (g.code || '') + ': ' + g.err);                                      // our side (template name, token, test-number list...): next call tries again
}

// ---- 4) optional AI summary of the recording ------------------------------------------------------------------
async function summarize(cid, url) {
  const T0 = Date.now(), lap = (m) => console.log('summary:', m, (Date.now() - T0) + 'ms');
  const OAI = String(process.env.STT_API_KEY || process.env.OPENAI_API_KEY || '').trim(); if (!OAI || !url) return;     // speech-to-text key (Groq / OpenAI / any OpenAI-compatible service). Claude cannot hear audio.
  const c = await sb.select('call_logs', 'select=status,duration_sec,ended_at,summary&pbx_call_id=eq.' + encodeURIComponent(cid) + '&limit=1');
  const row = c.ok && c.data && c.data[0];
  if (!row || row.summary || row.status !== 'answered' || !(row.duration_sec > MIN_SUMMARY_SECONDS)) { console.log('summary skipped:', row ? ('status=' + row.status + ' duration=' + row.duration_sec + ' has_summary=' + !!row.summary) : 'call row not found'); return; }
  const a = await fetch(url); if (!a.ok) { console.error('summary: recording download failed', a.status); return; }
  const buf = Buffer.from(await a.arrayBuffer()); if (!buf.length || buf.length > 24 * 1024 * 1024) { console.error('summary: recording size not usable', buf.length); return; }
  const fd = new FormData(); fd.append('file', new Blob([buf], { type: 'audio/mpeg' }), 'call.mp3'); fd.append('model', String(process.env.STT_MODEL || 'whisper-1').trim());
  fd.append('prompt', 'Phone call to an air ticket and immigration office in Brescia, Italy. Punjabi, Hindi, Italian and English are mixed. Write Punjabi and Hindi in Roman letters. Sat Sri Akal ji. Ticket Milano Delhi Amritsar, kithe jana hai, tusi, visa, decreto flussi, passport, PNR.');
  const tr = await fetch(String(process.env.STT_URL || 'https://api.openai.com/v1/audio/transcriptions').trim(), { method: 'POST', headers: { Authorization: 'Bearer ' + OAI }, body: fd });
  if (!tr.ok) { console.error('whisper', tr.status, String(await tr.text().catch(() => '')).slice(0, 160)); return; }
  const text = String((await tr.json()).text || '').replace(/\s+/g, ' ').trim(); lap('transcript ' + text.length + ' chars: ' + text.slice(0, 80)); if (text.length < 15) return;
  let sum = '';
  const AK = String(process.env.ANTHROPIC_API_KEY || '').trim();
  if (AK) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': AK, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: String(process.env.AI_MODEL || 'claude-haiku-5-5').trim(), max_tokens: 160,
          system: 'You summarise a phone call between a client and an air-ticket and immigration office. The call may be Punjabi, Hindi, Italian or English. Write EXACTLY 2 short lines in English: line 1 = what the customer wants (route, dates, passengers, or document/visa topic); line 2 = what was agreed or what staff must do next. No names unless said. No preamble.',
          messages: [{ role: 'user', content: text.slice(0, 6000) }] }) });
      if (r.ok) sum = String(((await r.json()).content || [{}])[0].text || '').trim();
      else console.error('summary: Claude answered', r.status, String(await r.text().catch(() => '')).slice(0, 200));
    } catch (e) { console.error('summary: could not reach Claude', String(e && e.message || e)); }
  } else { console.error('summary: ANTHROPIC_API_KEY is not set in Vercel'); }
  if (!sum) return;      // nothing saved: a raw transcript of a phone call would be unreadable
  const sv = await sb.rpc('zd_summary', { p_cid: cid, p_text: sum.split('\n').filter(Boolean).slice(0, 2).join('\n'), p_url: null });
  if (!sv.ok) console.error('summary: could not save', sv.status, String(sv.error).slice(0, 160)); else lap('saved');
  return;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  if (q.zd_echo !== undefined) { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.status(200).send(String(q.zd_echo)); }
  if (req.method !== 'POST') return res.status(200).send('ok');

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = Object.fromEntries(new URLSearchParams(b)); } }
  b = b || {};
  const ev = String(b.event || '').toUpperCase();
  if (!ev) return res.status(200).send('ok');

  // only Zadarma (who knows our secret) may write call data
  const got = req.headers['signature'] || req.headers['Signature'];
  if (!process.env.ZADARMA_SECRET || !Z.same(got, Z.webhookSig(b))) { console.error('zadarma webhook: bad signature for', ev); return res.status(403).send('bad signature'); }

  try {
    const r = await sb.rpc('zd_event', { p: b });
    if (!r.ok) console.error('zd_event', r.status, String(r.error).slice(0, 200));
    const cid = String(b.pbx_call_id || '');
    if (r.ok && cid && (ev === 'NOTIFY_END' || ev === 'NOTIFY_OUT_END')) {
      const p = await sb.rpc('zd_wa_plan', { p_cid: cid });
      if (p.ok && p.data && p.data.send) await sendTemplate(cid, p.data);
      else if (!p.ok) console.error('zd_wa_plan', String(p.error).slice(0, 200));
    }
    if (ev === 'NOTIFY_RECORD' && cid) {
      // if the file is not ready yet this fails quietly: the chat card has a "Load recording" button
      const l = await actions.recordLink(cid);
      if (!l.ok) console.error('recording link', String(l.error).slice(0, 120));
      else {
        const job = summarize(cid, l.url).catch((e) => console.error('summary', String(e)));
        if (waitUntil) waitUntil(job); else await job;       // with @vercel/functions Zadarma gets its answer at once and the summary finishes in the background
      }
    }
  } catch (e) { console.error('zadarma webhook', String(e)); }
  return res.status(200).send('ok');      // always 200 so Zadarma does not retry
};
module.exports.config = { maxDuration: 60 };
