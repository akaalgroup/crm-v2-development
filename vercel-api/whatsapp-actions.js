// Vercel endpoint: POST /api/whatsapp-actions   (header: Authorization: Bearer <staff Supabase access token>)
// Body: { action, ... }
//   send_text            { lead_id, text }
//   send_media           { lead_id, path, kind:"image"|"document", filename?, caption? }   (file already uploaded to Storage bucket "screenshots" under wa/<lead_id>/)
//   send_template        { lead_id, template, language?, components? }
//   call_accept          { call_id, sdp_answer }       first agent wins, others get { ok:false, taken:true }
//   call_reject          { call_id }                   declines the ringing call for everybody
//   call_terminate       { call_id }                   hang up an active call
//   call_permission_request { lead_id, text? }         asks the client to allow calls from us
//   call_start           { lead_id, sdp_offer }        outbound call; Meta's answer arrives in whatsapp_calls.sdp_answer
const sb = require('./_sb');

const GRAPH = 'https://graph.facebook.com/v21.0';
const TOKEN = () => process.env.WHATSAPP_TOKEN;
const PNID = () => process.env.WHATSAPP_PHONE_NUMBER_ID;
const CC = () => String(process.env.WA_DEFAULT_CC || '39').replace(/\D/g, '');
// The CRM page lives on GitHub Pages (another address than Vercel), so the browser needs CORS permission.
const ORIGINS = () => String(process.env.WA_ALLOWED_ORIGIN || 'https://akaalgroup.github.io,https://crmakaalgroup.vercel.app').split(',').map((x) => x.trim());
const cors = (res, req) => { const o = req && req.headers && req.headers.origin; const ok = ORIGINS(); res.setHeader('Access-Control-Allow-Origin', o && ok.indexOf(o) > -1 ? o : ok[0]); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); };
let REQ = null;
const out = (res, o, code) => { cors(res, REQ); return res.status(code || 200).json(o); };

async function graph(path, payload) {
  const r = await fetch(GRAPH + '/' + PNID() + '/' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { /* not json */ }
  return { ok: r.ok, status: r.status, j, err: (j.error && (j.error.error_user_msg || j.error.message)) || (r.ok ? '' : t.slice(0, 200)), code: j.error && j.error.code };
}
function toNumber(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (String(raw || '').trim().startsWith('00')) d = d.slice(2);
  else if (!String(raw || '').trim().startsWith('+') && CC() && d.length <= 11 && !d.startsWith(CC())) d = CC() + d;
  return d;
}
async function leadPhone(lead_id) {   // returns { to, lead, lastIn }
  const [lr, wr] = await Promise.all([
    sb.select('leads', 'select=id,data&id=eq.' + lead_id + '&limit=1'),
    sb.select('wa_inbox', 'select=phone,at&direction=eq.in&lead_id=eq.' + lead_id + '&order=at.desc&limit=1'),
  ]);
  const lead = lr.ok && lr.data && lr.data[0]; if (!lead) return null;
  const l10 = String((lead.data || {}).phone || '').replace(/\D/g, '').slice(-10);
  if (l10.length < 6) return { lead, to: '', lastIn: null };
  let last = wr.ok && wr.data && wr.data[0] ? wr.data[0] : null;
  if (!last) { const r2 = await sb.select('wa_inbox', 'select=phone,at&direction=eq.in&phone=like.*' + l10 + '&order=at.desc&limit=1'); last = r2.ok && r2.data && r2.data[0] ? r2.data[0] : null; }
  return { lead, to: (last && last.phone) || toNumber((lead.data || {}).phone), lastIn: last };
}
const saveChat = (id, to, text, uid, kind, media) => sb.rpc('wa_ingest', { p_wa_id: id, p_phone: to, p_name: '', p_text: text, p_dir: 'out', p_by: uid, p_kind: kind || 'text', p_media: media || null, p_recv: new Date().toISOString() });
const within24h = (last) => last && (Date.now() - Date.parse(last.at) <= 24 * 3600 * 1000);

async function signedUrl(path) {
  const r = await fetch(sb.URL_ + '/storage/v1/object/sign/screenshots/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'POST', headers: sb.H(), body: JSON.stringify({ expiresIn: 900 }) });
  const j = await r.json().catch(() => ({})); return r.ok && j.signedURL ? sb.URL_ + '/storage/v1' + j.signedURL : null;
}

const A = {};

A.send_text = async (b, u) => {
  const text = String(b.text || '').trim(); if (!b.lead_id || !text || text.length > 4000) return { ok: false, error: 'Write a message first.' };
  const p = await leadPhone(b.lead_id); if (!p) return { ok: false, error: 'Lead not found.' }; if (!p.to) return { ok: false, error: 'This lead has no phone number.' };
  if (!p.lastIn) return { ok: false, error: 'This client has not written on WhatsApp yet. Send a Template message first.' };
  if (!within24h(p.lastIn)) return { ok: false, error: 'More than 24 hours since the client\'s last message. Send a Template message.' };
  const g = await graph('messages', { messaging_product: 'whatsapp', recipient_type: 'individual', to: p.to, type: 'text', text: { body: text } });
  const id = g.j.messages && g.j.messages[0] && g.j.messages[0].id; if (!g.ok || !id) return { ok: false, error: g.err || 'WhatsApp did not accept the message.' };
  await saveChat(id, p.to, text, u.id); return { ok: true, id };
};

A.send_media = async (b, u) => {
  const kind = b.kind === 'image' ? 'image' : 'document';
  if (!b.lead_id || !b.path || String(b.path).includes('..') || !String(b.path).startsWith('wa/' + b.lead_id + '/')) return { ok: false, error: 'Invalid file.' };
  const p = await leadPhone(b.lead_id); if (!p || !p.to) return { ok: false, error: 'Lead / phone not found.' };
  if (!within24h(p.lastIn)) return { ok: false, error: 'More than 24 hours since the client\'s last message. Send a Template message.' };
  const link = await signedUrl(b.path); if (!link) return { ok: false, error: 'Could not read the uploaded file.' };
  const cap = String(b.caption || '').trim(), fname = String(b.filename || 'file').slice(0, 120);
  const payload = { messaging_product: 'whatsapp', recipient_type: 'individual', to: p.to, type: kind };
  payload[kind] = kind === 'image' ? Object.assign({ link }, cap ? { caption: cap } : {}) : Object.assign({ link, filename: fname }, cap ? { caption: cap } : {});
  const g = await graph('messages', payload);
  const id = g.j.messages && g.j.messages[0] && g.j.messages[0].id; if (!g.ok || !id) return { ok: false, error: g.err || 'WhatsApp did not accept the file.' };
  await saveChat(id, p.to, cap, u.id, kind, { path: b.path, type: kind, mime: kind === 'image' ? 'image/jpeg' : 'application/pdf', name: fname }); return { ok: true, id };
};

A.send_template = async (b, u) => {
  if (!b.lead_id || !b.template) return { ok: false, error: 'Template name missing.' };
  const p = await leadPhone(b.lead_id); if (!p || !p.to) return { ok: false, error: 'Lead / phone not found.' };
  const g = await graph('messages', { messaging_product: 'whatsapp', to: p.to, type: 'template', template: Object.assign({ name: String(b.template), language: { code: String(b.language || 'en') } }, b.components ? { components: b.components } : {}) });
  const id = g.j.messages && g.j.messages[0] && g.j.messages[0].id; if (!g.ok || !id) return { ok: false, error: g.err || 'Template not accepted.' };
  await saveChat(id, p.to, '[Template] ' + b.template, u.id); return { ok: true, id };
};

// ---------- calls ----------
A.call_accept = async (b, u) => {
  const callId = String(b.call_id || ''), sdp = String(b.sdp_answer || ''); if (!callId || !sdp) return { ok: false, error: 'call_id / sdp_answer missing.' };
  // 1) CLAIM the call. One SQL UPDATE ... WHERE answered_by IS NULL: only ONE agent can win, everybody else gets 0 rows.
  const cl = await sb.patch('whatsapp_calls', 'call_id=eq.' + encodeURIComponent(callId) + '&answered_by=is.null&status=eq.ringing', { answered_by: u.id, status: 'accepting', sdp_answer: sdp });
  if (!cl.ok) return { ok: false, error: cl.error || 'Database error.' };
  if (!cl.data || !cl.data.length) return { ok: false, taken: true, error: 'Another colleague already answered this call.' };
  // 2) pre_accept, then accept with the SAME answer (Meta requires identical SDP)
  const body = (action) => ({ messaging_product: 'whatsapp', call_id: callId, action, session: { sdp_type: 'answer', sdp } });
  const pre = await graph('calls', body('pre_accept'));
  if (!pre.ok) { await release(callId, u.id); return { ok: false, error: pre.err || 'Meta refused pre_accept (call may have ended).' }; }
  const acc = await graph('calls', body('accept'));
  if (!acc.ok) { await release(callId, u.id); return { ok: false, error: acc.err || 'Meta refused accept.' }; }
  await sb.patch('whatsapp_calls', 'call_id=eq.' + encodeURIComponent(callId) + '&answered_by=eq.' + u.id, { status: 'in_progress' });
  return { ok: true };
};
async function release(callId, uid) {   // Meta said no -> mark failed so nobody keeps ringing on a dead call
  await sb.patch('whatsapp_calls', 'call_id=eq.' + encodeURIComponent(callId) + '&answered_by=eq.' + uid, { status: 'failed', end_reason: 'accept failed' });
}
A.call_reject = async (b) => {
  const callId = String(b.call_id || ''); if (!callId) return { ok: false, error: 'call_id missing.' };
  const c = await sb.patch('whatsapp_calls', 'call_id=eq.' + encodeURIComponent(callId) + '&answered_by=is.null&status=eq.ringing', { status: 'rejected' });
  if (!c.ok || !c.data || !c.data.length) return { ok: false, taken: true, error: 'This call was already answered or ended.' };
  const g = await graph('calls', { messaging_product: 'whatsapp', call_id: callId, action: 'reject' });
  return g.ok ? { ok: true } : { ok: false, error: g.err || 'Meta refused reject.' };
};
A.call_terminate = async (b, u) => {
  const callId = String(b.call_id || ''); if (!callId) return { ok: false, error: 'call_id missing.' };
  const cur = await sb.select('whatsapp_calls', 'select=answered_by,status&call_id=eq.' + encodeURIComponent(callId) + '&limit=1');
  const row = cur.ok && cur.data && cur.data[0]; if (!row) return { ok: false, error: 'Call not found.' };
  if (row.answered_by && row.answered_by !== u.id) return { ok: false, error: 'Only the agent on this call can end it.' };
  const g = await graph('calls', { messaging_product: 'whatsapp', call_id: callId, action: 'terminate' });
  return g.ok ? { ok: true } : { ok: false, error: g.err || 'Meta refused terminate.' };   // final status + duration arrive by webhook
};
A.call_permission_request = async (b, u) => {
  const p = await leadPhone(b.lead_id); if (!p || !p.to) return { ok: false, error: 'Lead / phone not found.' };
  const text = String(b.text || 'AKAAL GROUP would like to call you on WhatsApp about your booking. Please allow calls.').slice(0, 1024);
  const g = await graph('messages', { messaging_product: 'whatsapp', recipient_type: 'individual', to: p.to, type: 'interactive', interactive: { type: 'call_permission_request', action: { name: 'call_permission_request' }, body: { text } } });
  const id = g.j.messages && g.j.messages[0] && g.j.messages[0].id; if (!g.ok || !id) return { ok: false, error: g.err || 'Permission request not accepted (client needs an open 24h chat window).' };
  await saveChat(id, p.to, '\u{1F4DE} Call permission requested', u.id); return { ok: true, id };
};
A.call_start = async (b, u) => {
  const sdp = String(b.sdp_offer || ''); const p = await leadPhone(b.lead_id);
  if (!sdp || !p || !p.to) return { ok: false, error: 'Lead / phone / offer missing.' };
  const g = await graph('calls', { messaging_product: 'whatsapp', to: p.to, action: 'connect', session: { sdp_type: 'offer', sdp } });
  const callId = g.j.calls && g.j.calls[0] && g.j.calls[0].id;
  if (!g.ok || !callId) {
    const noPerm = g.code === 138006 || /permission/i.test(g.err || '');
    return { ok: false, needs_permission: noPerm, error: noPerm ? 'The client has not allowed calls yet. Press "Request Call Permission" first and wait for their OK.' : (g.err || 'Meta refused the call.') };
  }
  // upsert: Meta's answer webhook may already have created the row, so only our own columns are written
  await sb.upsert('whatsapp_calls', { call_id: callId, client_phone: p.to, client_name: String((p.lead.data || {}).name || ''), lead_id: b.lead_id, direction: 'outbound', status: 'calling', sdp_offer: sdp, answered_by: u.id }, 'call_id');
  return { ok: true, call_id: callId };
};

async function handler(req, res) {
  REQ = req;
  if (req.method === 'OPTIONS') { cors(res, req); return res.status(204).end(); }
  if (req.method !== 'POST') return out(res, { ok: false, error: 'POST only' }, 405);
  const miss = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !process.env[k]);
  if (miss.length) return out(res, { ok: false, error: 'Vercel is missing: ' + miss.join(', ') + '. Add it in Settings > Environment Variables, then Redeploy.' });
  let u = null;
  try { u = await sb.userFrom(req); } catch (e) { console.error('auth', String(e)); return out(res, { ok: false, error: 'Could not reach Supabase. Check SUPABASE_URL in Vercel.' }); }
  if (!u) return out(res, { ok: false, error: 'Login check failed: ' + (sb.why.last || 'unknown') + '.' }, 401);
  if (!TOKEN() || !PNID()) return out(res, { ok: false, error: 'WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set in Vercel.' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const f = A[b.action]; if (!f) return out(res, { ok: false, error: 'Unknown action.' }, 400);
  try { return out(res, await f(b, u)); } catch (e) { console.error(b.action, String(e)); return out(res, { ok: false, error: 'Server error: ' + String(e.message || e).slice(0, 150) }); }
}
module.exports = handler;
