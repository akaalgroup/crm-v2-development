// Tiny Supabase REST helper (no npm packages needed). Files starting with "_" are NOT deployed as endpoints by Vercel.
// keep only https://xxxx.supabase.co (removes quotes, spaces, trailing slash and any path such as /rest/v1)
const URL_ = (function () { const raw = String(process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, ''); try { return new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw).origin; } catch (e) { return raw; } })();
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
// Old-style keys (eyJ...) are JWTs and go in both headers. New-style "sb_secret_..." keys are NOT JWTs: apikey header only.
const JWTKEY = !/^sb_/.test(KEY);
const H = (extra) => Object.assign({ apikey: KEY }, JWTKEY ? { Authorization: 'Bearer ' + KEY } : {}, { 'Content-Type': 'application/json' }, extra || {});

async function rest(method, path, body, prefer) {
  const r = await fetch(URL_ + '/rest/v1/' + path, { method, headers: H(prefer ? { Prefer: prefer } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
  return { ok: r.ok, status: r.status, data: j, error: r.ok ? null : (j && (j.message || j.error)) || t };
}
const select = (table, qs) => rest('GET', table + '?' + qs);
const rpc = (fn, args) => rest('POST', 'rpc/' + fn, args || {});
// insert or update by unique column; only the columns you pass are changed on conflict
const upsert = (table, row, onConflict) => rest('POST', table + '?on_conflict=' + onConflict, row, 'resolution=merge-duplicates,return=representation');
// atomic UPDATE ... WHERE ... RETURNING (this is what makes "first agent wins" race-safe)
const patch = (table, filter, row) => rest('PATCH', table + '?' + filter, row, 'return=representation');

// Who is calling our API? Verify the browser's Supabase login token and that the profile is active.
const why = { last: '' };
async function userFrom(req) {
  why.last = '';
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok) { why.last = 'no login token sent'; return null; }
  const r = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: KEY, Authorization: 'Bearer ' + tok } });
  if (!r.ok) { why.last = 'Supabase (' + URL_.replace(/^https?:\/\//, '') + ') answered ' + r.status + ' on /auth/v1/user. Address must be exactly https://qqyronghznqvnzpigjjq.supabase.co and the key the service_role / secret key of that project'; return null; }
  const u = await r.json(); if (!u || !u.id) { why.last = 'no user in token'; return null; }
  const p = await select('profiles', 'select=id,active&id=eq.' + u.id + '&limit=1');
  if (!p.ok) { why.last = 'could not read profiles (' + p.status + '): ' + String(p.error).slice(0, 80) + '. The key is probably the anon key, not service_role'; return null; }
  if (!p.data || !p.data[0]) { why.last = 'profile not found (the key is probably the anon key, not service_role)'; return null; }
  if (!p.data[0].active) { why.last = 'your account is not active'; return null; }
  return { id: u.id };
}
module.exports = { rest, select, rpc, upsert, patch, userFrom, why, H, URL_, KEY };
