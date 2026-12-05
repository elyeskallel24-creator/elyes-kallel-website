const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DATA = path.join(__dirname, 'business.json');
const DIR = path.join(__dirname, 'logos');
function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { description: '', logos: [] }; throw e; }
}
function save(d) {
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(d, null, 2));
  fs.renameSync(DATA + '.tmp', DATA);
}
async function read(req) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > 3000000) throw new Error('Too big'); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
module.exports = async function (req, res, url, allowed, json) {
  const m = req.method;
  if (url.startsWith('/logos/')) {
    const name = url.slice(7), file = path.join(DIR, name);
    if (!/^[a-f0-9-]+\.png$/.test(name) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000' });
    res.end(fs.readFileSync(file));
    return true;
  }
  if (!url.startsWith('/api/business')) return false;
  if (url === '/api/business' && m === 'GET') { json(res, 200, load()); return true; }
  if (!allowed(req, res)) return true;
  if (url === '/api/business/description' && m === 'PUT') {
    const body = await read(req), d = load();
    d.description = String(body.text || '').trim().slice(0, 3000);
    save(d); json(res, 200, d); return true;
  }
  if (url === '/api/business/logos' && m === 'POST') {
    const body = await read(req);
    let link = String(body.link || '').trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) link = 'https://' + link;
    try { const u = new URL(link); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0; link = u.href; }
    catch (e) { json(res, 400, { error: 'Invalid link' }); return true; }
    const img = Buffer.from(String(body.image || '').replace(/^data:image\/png;base64,/, ''), 'base64');
    if (img.length < 8 || img.toString('hex', 0, 8) !== '89504e470d0a1a0a') { json(res, 400, { error: 'Invalid image' }); return true; }
    const id = crypto.randomUUID(), d = load();
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, id + '.png'), img);
    d.logos.push({ id, file: id + '.png', link });
    save(d); json(res, 200, d); return true;
  }
  if (url.startsWith('/api/business/logos/') && m === 'DELETE') {
    const id = url.slice(20), d = load();
    d.logos = d.logos.filter(l => l.id !== id);
    save(d); json(res, 200, d); return true;
  }
  json(res, 404, { error: 'Not found' });
  return true;
};
