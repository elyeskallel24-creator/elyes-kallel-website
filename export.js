const fs = require('fs'), path = require('path');
const SRV = path.join(__dirname, '..', 'elyes-server');
const load = (name, empty) => {
  const f = path.join(SRV, name + '.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : empty;
};
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const sql = [], files = [];
let pos = 0;
const item = (section, x) => {
  const { id, ...data } = x;
  sql.push('INSERT OR REPLACE INTO items (id, section, data, pos) VALUES (' + [q(id), q(section), q(JSON.stringify(data)), ++pos].join(', ') + ');');
};
const text = (section, data) => sql.push('INSERT OR REPLACE INTO texts (section, data) VALUES (' + q(section) + ', ' + q(JSON.stringify(data)) + ');');
const file = (folder, key, name) => files.push({ key: key + '/' + name, value: fs.readFileSync(path.join(SRV, folder, name)).toString('base64'), base64: true });

const tenets = load('tenets', []), business = load('business', { description: '', logos: [] });
const fighting = load('fighting', { description: '', link: '', photos: [] }), album = load('album', []), socials = load('socials', []);
tenets.forEach(x => item('tenets', x));
text('business', { description: business.description });
business.logos.forEach(x => { item('business', x); file('logos', 'logos', x.file); });
text('fighting', { description: fighting.description, link: fighting.link });
fighting.photos.forEach(x => { item('fighting', x); file('photos', 'photos', x.file); });
album.forEach(x => { item('album', x); file('album-photos', 'album', x.file); file('album-photos', 'album', x.thumb); });
socials.forEach(x => { item('socials', x); file('logos', 'logos', x.file); });

fs.writeFileSync(path.join(__dirname, 'data.sql'), sql.join('\n'));
fs.writeFileSync(path.join(__dirname, 'files.json'), JSON.stringify(files));
console.log('Tenets ' + tenets.length + ', business logos ' + business.logos.length + ', fighting photos ' + fighting.photos.length + ', album photos ' + album.length + ', socials ' + socials.length + ', image files ' + files.length);
