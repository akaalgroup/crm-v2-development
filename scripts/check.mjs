// npm run check : quick safety checks before you push to GitHub (no network, no dependencies)
import fs from 'fs'; import path from 'path';
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === 'dist' || e.name === 'legacy' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
let bad = 0; const fail = m => { console.log('FAIL', m); bad++; };
// 1) secrets must never be in browser files
const browser = ['index.html', ...walk('src'), ...walk('public')].filter(f => /\.(js|css|html|mjs)$/.test(f));
const SECRET = /(service_role|sk-ant-[A-Za-z0-9]|sk-proj-[A-Za-z0-9]|gsk_[A-Za-z0-9]{10}|EAAG[A-Za-z0-9]{20}|ZADARMA_SECRET|SUPABASE_SERVICE_ROLE_KEY)/;
for (const f of browser) { const t = fs.readFileSync(f, 'utf8').replace(/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+/g, ''); const m = t.match(SECRET); if (m) fail('secret-like text in ' + f + ': ' + m[0]); }
// 2) every relative import resolves
for (const f of walk('src').filter(f => f.endsWith('.js'))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)) if (!fs.existsSync(path.join(path.dirname(f), m[1]))) fail(f + ' imports missing ' + m[1]);
// 3) webhook routes must keep existing
for (const r of ['api/zadarma-webhook.js', 'api/webhooks/zadarma.js', 'api/whatsapp-webhook.js', 'api/whatsapp-actions.js', 'api/zadarma-actions.js']) if (!fs.existsSync(r)) fail('missing route file ' + r);
// 4) package.json must NOT be type:module (api/*.js are CommonJS)
if (JSON.parse(fs.readFileSync('package.json', 'utf8')).type === 'module') fail('package.json has "type":"module": this breaks api/*.js');
// 5) api/ and the reference copy vercel-api/ must match
for (const f of ['zadarma-webhook.js', 'zadarma-actions.js', 'whatsapp-actions.js', 'whatsapp-webhook.js', '_zd.js', '_sb.js']) if (fs.readFileSync('api/' + f, 'utf8') !== fs.readFileSync('vercel-api/' + f, 'utf8')) fail('vercel-api/' + f + ' differs from api/' + f);
console.log(bad ? bad + ' problem(s)' : 'OK: no secrets in browser files, imports resolve, webhook routes present, api copies match');
process.exit(bad ? 1 : 0);
