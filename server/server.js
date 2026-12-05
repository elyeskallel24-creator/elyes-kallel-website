const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { pipeline } = require('stream');
const SITE = path.join(__dirname, '..', 'elyes-site');
const DATA = path.join(__dirname, 'tenets.json');
const PASSWORD = process.env.ADMIN_PASSWORD;
if (!PASSWORD) throw new Error('Set ADMIN_PASSWORD first');
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' };
const PUBLIC = ['index.html', 'admin.html', 'favicon.png', 'poster.jpg', 'bg_1080.mp4', 'bg_720.mp4', 'bg_mobile.mp4'];
const fails = new Map();
const hash = s => crypto.createHash('sha256').update(String(s)).digest();
function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function save(list) {
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(list, null, 2));
  fs.renameSync(DATA + '.tmp', DATA);
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function allowed(req, res) {
  const ip = req.socket.remoteAddress;
  let f = fails.get(ip);
  if (f && Date.now() - f.time > 900000) { fails.delete(ip); f = null; }
  if (f && f.count >= 10) { json(res, 429, { error: 'Too many attempts' }); return false; }
  if (crypto.timingSafeEqual(hash(req.headers['x-password'] || ''), hash(PASSWORD))) { fails.delete(ip); return true; }
  fails.set(ip, { count: f ? f.count + 1 : 1, time: Date.now() });
  json(res, 401, { error: 'Wrong password' });
  return false;
}
async function handle(req, res) {
  const url = req.url.split('?')[0];
  if (await require('./socials')(req, res, url, allowed, json)) return;
  if (await require('./album')(req, res, url, allowed, json)) return;
  if (await require('./fighting')(req, res, url, allowed, json)) return;
  if (await require('./business')(req, res, url, allowed, json)) return;
  if (url === '/api/tenets' && req.method === 'GET') return json(res, 200, load());
  if (url === '/api/login' && req.method === 'POST') { if (allowed(req, res)) json(res, 200, { ok: true }); return; }
  if (url === '/api/tenets' && req.method === 'POST') {
    if (!allowed(req, res)) return;
    req.setEncoding('utf8');
    let body = '';
    for await (const part of req) { body += part; if (body.length > 10000) return json(res, 413, { error: 'Too long' }); }
    const text = String(JSON.parse(body).text || '').trim();
    if (!text) return json(res, 400, { error: 'Empty' });
    const list = load();
    list.push({ id: crypto.randomUUID(), text });
    save(list);
    return json(res, 200, list);
  }
  if (url.startsWith('/api/tenets/') && req.method === 'DELETE') {
    if (!allowed(req, res)) return;
    const list = load().filter(t => t.id !== url.slice(12));
    save(list);
    return json(res, 200, list);
  }
  const name = url === '/' ? 'index.html' : url === '/admin' ? 'admin.html' : url.slice(1);
  const file = path.join(SITE, name);
  if (!PUBLIC.includes(name) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  const size = fs.statSync(file).size;
  const head = { 'Content-Type': TYPES[path.extname(name)], 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  let start = 0, end = size - 1, code = 200;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    if (r[1]) { start = Number(r[1]); if (r[2]) end = Math.min(Number(r[2]), size - 1); }
    else start = Math.max(size - Number(r[2]), 0);
    if (start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
    code = 206;
    head['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  }
  head['Content-Length'] = end - start + 1;
  res.writeHead(code, head);
  if (req.method === 'HEAD') return res.end();
  pipeline(fs.createReadStream(file, { start, end }), res, () => {});
}
http.createServer((req, res) => {
  handle(req, res).catch(e => { console.error(e); if (!res.headersSent) json(res, 500, { error: 'Server error' }); });
}).listen(8080, '127.0.0.1', () => console.log('Server running: http://127.0.0.1:8080  (keep this window open)'));





