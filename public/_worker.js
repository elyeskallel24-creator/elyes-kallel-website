const J = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const bad = (message, status = 400) => J({ error: message }, status);

async function list(env, section) {
  const r = await env.DB.prepare('SELECT id, data FROM items WHERE section = ? ORDER BY pos, rowid').bind(section).all();
  return r.results.map(x => ({ id: x.id, ...JSON.parse(x.data) }));
}
async function texts(env, section) {
  const r = await env.DB.prepare('SELECT data FROM texts WHERE section = ?').bind(section).first();
  return r ? JSON.parse(r.data) : {};
}
async function view(env, section) {
  if (section === 'business') return { description: '', ...(await texts(env, section)), logos: await list(env, section) };
  if (section === 'fighting') return { description: '', link: '', ...(await texts(env, section)), photos: await list(env, section) };
  return list(env, section);
}
async function setTexts(env, section, data) {
  await env.DB.prepare('INSERT OR REPLACE INTO texts (section, data) VALUES (?, ?)').bind(section, JSON.stringify(data)).run();
}
async function add(env, section, id, data) {
  await env.DB.prepare('INSERT INTO items (id, section, data, pos) VALUES (?, ?, ?, ?)').bind(id, section, JSON.stringify(data), Date.now()).run();
}
async function hash(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
async function refuse(request, env) {
  if (!env.ADMIN_PASSWORD) return bad('Password not set', 503);
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  let f = await env.DB.prepare('SELECT count, time FROM fails WHERE ip = ?').bind(ip).first();
  if (f && Date.now() - f.time > 900000) f = null;
  if (f && f.count >= 10) return bad('Too many attempts', 429);
  const a = await hash(request.headers.get('x-password') || ''), b = await hash(env.ADMIN_PASSWORD);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  if (!diff) { if (f) await env.DB.prepare('DELETE FROM fails WHERE ip = ?').bind(ip).run(); return null; }
  await env.DB.prepare('INSERT INTO fails (ip, count, time) VALUES (?1, 1, ?2) ON CONFLICT(ip) DO UPDATE SET count = CASE WHEN ?2 - time > 900000 THEN 1 ELSE count + 1 END, time = ?2').bind(ip, Date.now()).run();
  return bad('Wrong password', 401);
}
function cleanLink(value) {
  let link = String(value || '').trim();
  if (!link) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) link = 'https://' + link;
  try {
    const u = new URL(link);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch (e) { return null; }
}
async function image(data, type) {
  const prefix = 'data:image/' + type + ';base64,';
  if (typeof data !== 'string' || !data.startsWith(prefix)) return null;
  const bytes = new Uint8Array(await (await fetch(data)).arrayBuffer());
  const magic = type === 'png' ? [0x89, 0x50, 0x4e, 0x47] : [0xff, 0xd8, 0xff];
  return magic.every((v, i) => bytes[i] === v) ? bytes : null;
}

async function handle(request, env) {
  const path = new URL(request.url).pathname, method = request.method;

  const file = /^\/(logos|photos|album)\/([a-f0-9-]+(?:_s)?\.(png|jpg))$/.exec(path);
  if (file) {
    const body = await env.FILES.get(path.slice(1), 'stream');
    if (!body) return new Response('Not found', { status: 404 });
    return new Response(body, { headers: { 'content-type': file[3] === 'png' ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=31536000' } });
  }
  if (path === '/api/login' && method === 'POST') return (await refuse(request, env)) || J({ ok: true });

  const m = /^\/api\/(tenets|business|fighting|album|socials)(?:\/(.*))?$/.exec(path);
  if (!m) return bad('Not found', 404);
  const section = m[1], rest = m[2] || '';
  if (method === 'GET' && !rest) return J(await view(env, section));
  const no = await refuse(request, env);
  if (no) return no;

  if (method === 'DELETE') {
    const id = rest.split('/').pop();
    await env.DB.prepare('DELETE FROM items WHERE id = ? AND section = ?').bind(id, section).run();
    return J(await view(env, section));
  }
  if (Number(request.headers.get('content-length') || 0) > 8000000) return bad('Too big', 413);
  const body = await request.json(), id = crypto.randomUUID();

  if (section === 'tenets' && method === 'POST') {
    const text = String(body.text || '').trim().slice(0, 3000);
    if (!text) return bad('Empty');
    await add(env, section, id, { text });
  } else if (section === 'business' && rest === 'description' && method === 'PUT') {
    await setTexts(env, section, { description: String(body.text || '').trim().slice(0, 3000) });
  } else if (section === 'fighting' && !rest && method === 'PUT') {
    const link = cleanLink(body.link);
    if (link === null) return bad('Invalid link');
    await setTexts(env, section, { description: String(body.text || '').trim().slice(0, 3000), link });
  } else if (((section === 'business' && rest === 'logos') || (section === 'socials' && !rest)) && method === 'POST') {
    const link = cleanLink(body.link);
    if (!link) return bad('Invalid link');
    const bytes = await image(body.image, 'png');
    if (!bytes) return bad('Invalid image');
    await env.FILES.put('logos/' + id + '.png', bytes);
    await add(env, section, id, { file: id + '.png', link });
  } else if (section === 'fighting' && rest === 'photos' && method === 'POST') {
    const bytes = await image(body.image, 'jpeg');
    if (!bytes) return bad('Invalid image');
    await env.FILES.put('photos/' + id + '.jpg', bytes);
    await add(env, section, id, { file: id + '.jpg' });
  } else if (section === 'album' && !rest && method === 'POST') {
    const full = await image(body.image, 'jpeg'), small = await image(body.thumb, 'jpeg');
    if (!full || !small) return bad('Invalid image');
    await env.FILES.put('album/' + id + '.jpg', full);
    await env.FILES.put('album/' + id + '_s.jpg', small);
    await add(env, section, id, { file: id + '.jpg', thumb: id + '_s.jpg' });
  } else {
    return bad('Not found', 404);
  }
  return J(await view(env, section));
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (e) { console.error(e); return bad('Server error', 500); }
  }
};
