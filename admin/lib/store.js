// JSON-file repository with atomic writes. Swap this module for SQLite/D1 later;
// the domain code only uses read(name) / write(name, data).
const fs = require('fs');
const path = require('path');
const DATA_DIR = process.env.AMS_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function read(name, fallback = []) {
  const f = path.join(DATA_DIR, name + '.json');
  if (!fs.existsSync(f)) return fallback;
  return JSON.parse(fs.readFileSync(f, 'utf-8'));
}
function write(name, data) {
  const f = path.join(DATA_DIR, name + '.json');
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, f);
}
const uid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
module.exports = { read, write, uid, DATA_DIR };
