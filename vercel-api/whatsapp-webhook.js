// Vercel endpoint: https://YOUR-SITE.vercel.app/api/whatsapp-webhook   <- put this as Callback URL in Meta (WhatsApp > Configuration)
// - GET  : Meta verification (WHATSAPP_VERIFY_TOKEN)
// - POST : checks Meta's signature (WHATSAPP_APP_SECRET), then
//     * "calls" changes  -> handled here -> table whatsapp_calls (Supabase Realtime rings every staff screen)
//     * everything else (messages, voice notes, photos, PDFs, sent/delivered/read ticks) -> forwarded UNCHANGED to your existing
//       Supabase function "whatsapp-webhook", which already saves chats, downloads media, runs auto-stage, AI tags and the PDF register.
const crypto = require('crypto');
const sb = require('./_sb');

function readRaw(req) {
  return new Promise((resolve) => {
    if (typeof req.body === 'string') return resolve(req.body);
    if (Buffer.isBuffer(req.body)) return resolve(req.body.toString('utf8'));
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', () => resolve(''));
  });
}
function sigOk(raw, header) {
  const secret = process.env.WHATSAPP_APP_SECRET || '';
  if (!secret) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(String(header || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);

async function leadFor(phone) {
  const l = last10(phone); if (l.length < 6) return { lead_id: null, name: '' };
  const w = await sb.select('wa_inbox', 'select=lead_id&phone=like.*' + l + '&lead_id=not.is.null&order=at.desc&limit=1');
  const id = w.ok && w.data && w.data[0] ? w.data[0].lead_id : null;
  if (!id) return { lead_id: null, name: '' };
  const x = await sb.select('leads', 'select=data&id=eq.' + id + '&limit=1');
  return { lead_id: id, name: x.ok && x.data && x.data[0] ? String((x.data[0].data || {}).name || '') : '' };
}

async function handleCall(call, value) {
  const callId = call.id; if (!callId) return;
  const ev = String(call.event || '').toLowerCase();
  const outbound = String(call.direction || '').toUpperCase() === 'BUSINESS_INITIATED';
  const phone = String((outbound ? call.to : call.from) || '').replace(/\D/g, '');

  if (ev === 'connect') {
    if (!outbound) {   // customer is calling us -> ring everybody
      const lf = await leadFor(phone);
      const prof = ((value.contacts || [])[0] || {}).profile || {};
      const r = await sb.upsert('whatsapp_calls', {
        call_id: callId, client_phone: phone, client_name: lf.name || prof.name || '', lead_id: lf.lead_id,
        direction: 'inbound', status: 'ringing', sdp_offer: (call.session || {}).sdp || null,
      }, 'call_id');
      if (!r.ok) console.error('call insert', r.error);
    } else {            // Meta's SDP answer for a call WE started: the browser of the agent who dialled applies it
      const r = await sb.upsert('whatsapp_calls', { call_id: callId, client_phone: phone, direction: 'outbound', sdp_answer: (call.session || {}).sdp || null }, 'call_id');
      if (!r.ok) console.error('call answer', r.error);
    }
    return;
  }
  if (ev === 'terminate') {
    const cur = await sb.select('whatsapp_calls', 'select=status,answered_by,direction&call_id=eq.' + encodeURIComponent(callId) + '&limit=1');
    const row = cur.ok && cur.data && cur.data[0] ? cur.data[0] : null;
    const ms = String(call.status || '').toUpperCase();
    const dur = parseInt(call.duration, 10) || 0;
    let st = 'completed';
    if (ms === 'FAILED') st = 'failed';
    else if (row && row.status === 'rejected') st = 'rejected';
    else if (!dur && (!row || row.status === 'ringing' || row.status === 'calling')) st = row && row.direction === 'outbound' ? 'rejected' : 'missed';
    const err = ((call.errors || [])[0] || {});
    await sb.upsert('whatsapp_calls', { call_id: callId, client_phone: phone || undefined, status: st, duration_seconds: dur, end_reason: err.message || (ms || null) }, 'call_id');
    return;
  }
}
async function handleCallStatus(s) {   // RINGING / ACCEPTED / REJECTED for calls
  if (!s || !s.id) return;
  const st = String(s.status || '').toUpperCase();
  const map = { RINGING: null, ACCEPTED: 'in_progress', REJECTED: 'rejected' };
  if (st === 'ACCEPTED' || st === 'REJECTED') {
    // never go backwards: only update calls that are still open
    await sb.patch('whatsapp_calls', 'call_id=eq.' + encodeURIComponent(s.id) + '&status=in.(ringing,calling,accepting)', { status: map[st] });
  }
}

async function handler(req, res) {
  if (req.method === 'GET') {
    const q = req.query || {};
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] && q['hub.verify_token'] === process.env.WHATSAPP_VERIFY_TOKEN) return res.status(200).send(String(q['hub.challenge'] || ''));
    return res.status(403).send('forbidden');
  }
  if (req.method !== 'POST') return res.status(405).send('method not allowed');

  const raw = await readRaw(req);
  if (!sigOk(raw, req.headers['x-hub-signature-256'])) { console.warn('bad signature'); return res.status(403).send('bad signature'); }
  let body; try { body = JSON.parse(raw); } catch (e) { return res.status(400).send('bad json'); }

  const rest = { object: body.object, entry: [] };
  const jobs = [];
  for (const entry of body.entry || []) {
    const keep = [];
    for (const ch of entry.changes || []) {
      if (ch.field === 'calls') {
        const v = ch.value || {};
        for (const c of v.calls || []) jobs.push(handleCall(c, v).catch((e) => console.error('call', String(e))));
        for (const s of v.statuses || []) jobs.push(handleCallStatus(s).catch((e) => console.error('call status', String(e))));
      } else keep.push(ch);
    }
    if (keep.length) rest.entry.push(Object.assign({}, entry, { changes: keep }));
  }
  if (rest.entry.length) {
    const fwd = process.env.WA_FORWARD_URL || (sb.URL_ + '/functions/v1/whatsapp-webhook');
    jobs.push(fetch(fwd, { method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-key': process.env.WA_WEBHOOK_KEY || '' }, body: JSON.stringify(rest) })
      .then(async (r) => { if (!r.ok) console.error('forward failed', r.status, (await r.text()).slice(0, 200)); })
      .catch((e) => console.error('forward', String(e))));
  }
  await Promise.all(jobs);   // Vercel stops the function after the answer, so finish first (calls are tiny and fast)
  return res.status(200).send('ok');
}
module.exports = handler;
module.exports.config = { api: { bodyParser: false } };   // we need the raw body to check Meta's signature
