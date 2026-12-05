const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DATA = path.join(__dirname, 'fighting.json');
const DIR = path.join(__dirname, 'photos');
function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { description: '', link: '', photos: [] }; throw e; }
}
function save(d) {
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(d, null, 2));
  fs.renameSync(DATA + '.tmp', DATA);
}
async function read(req) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > 6000000) throw new Error('Too big'); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
module.exports = async function (req, res, url, allowed, json) {
  const m = req.method;
  if (url.startsWith('/photos/')) {
    const name = url.slice(8), file = path.join(DIR, name);
    if (!/^[a-f0-9-]+\.jpg$/.test(name) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000' });
    res.end(fs.readFileSync(file));
    return true;
  }
  if (!url.startsWith('/api/fighting')) return false;
  if (url === '/api/fighting' && m === 'GET') { json(res, 200, load()); return true; }
  if (!allowed(req, res)) return true;
  if (url === '/api/fighting' && m === 'PUT') {
    const body = await read(req), d = load();
    let link = String(body.link || '').trim();
    if (link) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) link = 'https://' + link;
      try { const u = new URL(link); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0; link = u.href; }
      catch (e) { json(res, 400, { error: 'Invalid link' }); return true; }
    }
    d.description = String(body.text || '').trim().slice(0, 3000);
    d.link = link;
    save(d); json(res, 200, d); return true;
  }
  if (url === '/api/fighting/photos' && m === 'POST') {
    const body = await read(req);
    const img = Buffer.from(String(body.image || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    if (img.length < 4 || img.toString('hex', 0, 3) !== 'ffd8ff') { json(res, 400, { error: 'Invalid image' }); return true; }
    const id = crypto.randomUUID(), d = load();
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, id + '.jpg'), img);
    d.photos.push({ id, file: id + '.jpg' });
    save(d); json(res, 200, d); return true;
  }
  if (url.startsWith('/api/fighting/photos/') && m === 'DELETE') {
    const id = url.slice(21), d = load();
    d.photos = d.photos.filter(p => p.id !== id);
    save(d); json(res, 200, d); return true;
  }
  json(res, 404, { error: 'Not found' });
  return true;
};
