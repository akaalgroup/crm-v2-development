// Vercel endpoint: POST /api/zadarma-actions   (header: Authorization: Bearer <staff Supabase access token>)
//   { action:"record", pbx_call_id }       renews the recording link of a call (links expire)
const sb = require('./_sb');
const Z = require('./_zd');
const REC_SECONDS = 5184000;   // longest life Zadarma allows (60 days)

async function recordLink(cid) {
  const r = await Z.zd('/v1/pbx/record/request/', { pbx_call_id: cid, lifetime: REC_SECONDS });
  if (!r.ok) return { ok: false, error: r.error };
  const url = r.j.link || (Array.isArray(r.j.links) && r.j.links[0]) || '';
  if (!url) return { ok: false, error: 'no recording yet' };
  const until = r.j.lifetime_till ? new Date(String(r.j.lifetime_till).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(r.j.lifetime_till)) ? '' : 'Z')) : new Date(Date.now() + REC_SECONDS * 1000);
  await sb.rpc('zd_record', { p_cid: cid, p_url: url, p_until: isNaN(until) ? new Date(Date.now() + 3600e3).toISOString() : until.toISOString() });
  return { ok: true, url };
}

module.exports = async (req, res) => {
  Z.cors(res, req);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const u = await sb.userFrom(req);
  if (!u) return res.status(401).json({ ok: false, error: 'Login check failed: ' + (sb.why.last || 'please log in again') });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } } b = b || {};

  if (b.action === 'record') {
    if (!b.pbx_call_id) return res.status(400).json({ ok: false, error: 'pbx_call_id missing' });
    return res.status(200).json(await recordLink(String(b.pbx_call_id)));
  }
  return res.status(400).json({ ok: false, error: 'unknown action' });
};
module.exports.recordLink = recordLink;
