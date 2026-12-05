const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DATA = path.join(__dirname, 'album.json');
const DIR = path.join(__dirname, 'album-photos');
function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function save(d) {
  fs.writeFileSync(DATA + '.tmp', JSON.stringify(d, null, 2));
  fs.renameSync(DATA + '.tmp', DATA);
}
async function read(req) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > 8000000) throw new Error('Too big'); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
function jpeg(data) {
  const b = Buffer.from(String(data || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  return b.length > 3 && b.toString('hex', 0, 3) === 'ffd8ff' ? b : null;
}
module.exports = async function (req, res, url, allowed, json) {
  const m = req.method;
  if (url.startsWith('/album/')) {
    const name = url.slice(7), file = path.join(DIR, name);
    if (!/^[a-f0-9-]+(_s)?\.jpg$/.test(name) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000' });
    res.end(fs.readFileSync(file));
    return true;
  }
  if (!url.startsWith('/api/album')) return false;
  if (url === '/api/album' && m === 'GET') { json(res, 200, load()); return true; }
  if (!allowed(req, res)) return true;
  if (url === '/api/album' && m === 'POST') {
    const body = await read(req), full = jpeg(body.image), small = jpeg(body.thumb);
    if (!full || !small) { json(res, 400, { error: 'Invalid image' }); return true; }
    const id = crypto.randomUUID(), d = load();
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, id + '.jpg'), full);
    fs.writeFileSync(path.join(DIR, id + '_s.jpg'), small);
    d.push({ id, file: id + '.jpg', thumb: id + '_s.jpg' });
    save(d); json(res, 200, d); return true;
  }
  if (url.startsWith('/api/album/') && m === 'DELETE') {
    const d = load().filter(p => p.id !== url.slice(11));
    save(d); json(res, 200, d); return true;
  }
  json(res, 404, { error: 'Not found' });
  return true;
};
