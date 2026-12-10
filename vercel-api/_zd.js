// Zadarma helpers (no npm packages). Files starting with "_" are NOT deployed as endpoints by Vercel.
const crypto = require('crypto');
const KEY = () => String(process.env.ZADARMA_KEY || '').trim();
const SECRET = () => String(process.env.ZADARMA_SECRET || '').trim();

// PHP http_build_query / urlencode style (space = +, ~ and !'()* encoded) - the signature must be made from exactly the text that is sent
const enc = (v) => encodeURIComponent(String(v)).replace(/%20/g, '+').replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// Signature of a REQUEST to Zadarma:  base64( hex( HMAC-SHA1( path + query + md5(query), secret ) ) )
function sign(path, params) {
  const qs = Object.keys(params || {}).sort().map((k) => enc(k) + '=' + enc(params[k])).join('&');
  const md5 = crypto.createHash('md5').update(qs).digest('hex');
  const hex = crypto.createHmac('sha1', SECRET()).update(path + qs + md5).digest('hex');
  return { qs, sig: Buffer.from(hex).toString('base64') };
}

// GET https://api.zadarma.com/v1/...   e.g. zd('/v1/webrtc/get_key/', { sip: '123456-100' })
async function zd(path, params) {
  if (!KEY() || !SECRET()) return { ok: false, error: 'ZADARMA_KEY / ZADARMA_SECRET are not set in Vercel.' };
  const { qs, sig } = sign(path, params);
  try {
    const r = await fetch('https://api.zadarma.com' + path + (qs ? '?' + qs : ''), { headers: { Authorization: KEY() + ':' + sig } });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { /* not json */ }
    const ok = r.ok && j.status === 'success';
    return { ok, status: r.status, j, error: ok ? '' : (j.message || t.slice(0, 160) || ('HTTP ' + r.status)) };
  } catch (e) { return { ok: false, error: 'Could not reach Zadarma: ' + String(e && e.message || e) }; }
}

// Signature of a WEBHOOK from Zadarma (header "Signature"): base64( hex( HMAC-SHA1( fields joined, secret ) ) )
function webhookSig(b) {
  const g = (k) => String(b[k] == null ? '' : b[k]);
  const ev = String(b.event || '').toUpperCase();
  let s;
  if (ev === 'NOTIFY_ANSWER') s = g('caller_id') + g('destination') + g('call_start');
  else if (ev === 'NOTIFY_OUT_START' || ev === 'NOTIFY_OUT_END') s = g('internal') + g('destination') + g('call_start');
  else if (ev === 'NOTIFY_RECORD') s = g('pbx_call_id') + g('call_id_with_rec');
  else s = g('caller_id') + g('called_did') + g('call_start');       // START, INTERNAL, END
  return Buffer.from(crypto.createHmac('sha1', SECRET()).update(s).digest('hex')).toString('base64');
}
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// CORS: the CRM page may be on GitHub Pages or Vercel
const ORIGINS = () => String(process.env.WA_ALLOWED_ORIGIN || 'https://akaalgroup.github.io,https://crmakaalgroup.vercel.app').split(',').map((x) => x.trim());
function cors(res, req) {
  const o = req && req.headers && req.headers.origin, ok = ORIGINS();
  res.setHeader('Access-Control-Allow-Origin', o && ok.indexOf(o) > -1 ? o : ok[0]); res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
module.exports = { zd, sign, webhookSig, same, cors, enc };
