const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = 3000;

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.use(cors({ origin: false }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// ---------------------------------------------------------------------------
// Data helpers – read / write JSON files in ./data
// ---------------------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');

// Auto-create data directory if it doesn't exist
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  console.log('📁 Created data directory:', DATA_DIR);
}

function readJSON(file) {
  const filePath = path.join(DATA_DIR, file);
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

function writeJSON(file, data) {
  const filePath = path.join(DATA_DIR, file);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}


// ---------------------------------------------------------------------------
// Auth – scrypt password hashes + in-memory sessions (HttpOnly cookie)
// ---------------------------------------------------------------------------
const SESSION_TTL = 8 * 3600 * 1000;
const sessions = new Map(); // token -> { adminId, expires }

const { hashPassword, verifyPassword, parseCookies } = require('./lib/auth');
// One-off migration: hash any plaintext password found in admins.json
(function migrateAdmins() {
  const admins = readJSON('admins.json');
  let changed = false;
  for (const a of admins) {
    if (a.password) { a.password_hash = hashPassword(a.password); delete a.password; changed = true; }
  }
  if (changed) { writeJSON('admins.json', admins); console.log('🔐 Đã băm mật khẩu admin (scrypt).'); }
})();

const publicAdmin = (a) => { const { password, password_hash, ...rest } = a; return rest; };
function currentAdmin(req) {
  const s = sessions.get(parseCookies(req).ams_session);
  if (!s || s.expires < Date.now()) return null;
  return readJSON('admins.json').find((a) => a.id === s.adminId) || null;
}
function requireAuth(req, res, next) {
  const admin = currentAdmin(req);
  if (!admin) return res.status(401).json({ error: 'Cần đăng nhập' });
  req.admin = admin;
  next();
}
const attempts = new Map();
app.post('/api/auth/login', (req, res) => {
  const key = req.ip;
  const rec = attempts.get(key) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60000) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 10) return res.status(429).json({ error: 'Thử lại sau ít phút' });
  const { username, password } = req.body || {};
  const admin = readJSON('admins.json').find((a) => a.username === username);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    rec.n++; attempts.set(key, rec);
    return res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { adminId: admin.id, expires: Date.now() + SESSION_TTL });
  res.setHeader('Set-Cookie', `ams_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL / 1000}`);
  res.json(publicAdmin(admin));
});
app.post('/api/auth/logout', (req, res) => {
  sessions.delete(parseCookies(req).ams_session);
  res.setHeader('Set-Cookie', 'ams_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/auth/me', requireAuth, (req, res) => res.json(publicAdmin(req.admin)));

// AMS 2.0 domain API (agents, orders, lifecycle, status layer, exports)
require('./lib/seed').seed();
const v2 = require('./routes/v2');
app.use('/api/public', v2.pub);
app.use('/api/v2', requireAuth, v2.api);
app.use('/api/agent', require('./routes/agent'));

// Link giới thiệu của đại sứ: /r/<mã>?p=<sản phẩm>. Đếm lượt bấm, nhớ mã đại sứ 30 ngày (cookie), rồi chuyển tới
// landing page của sản phẩm (đã gắn mã) hoặc trang đăng ký tư vấn. Không có sản phẩm thì về trang đăng ký tư vấn chung.
const clickHits = new Map();
app.get('/r/:code', (req, res) => {
  const portal = require('./lib/portal'); const store = require('./lib/store');
  const code = String(req.params.code || '').trim().toUpperCase();
  const a = store.read('agents').find((x) => x.code.toUpperCase() === code);
  if (!a || a.link_active === false) return res.redirect(302, '/dang-ky-tu-van.html');
  const key = String(req.query.p || '').slice(0, 60);
  const t = key ? portal.salesTarget(a, key) : null;
  // Chống bơm lượt: mỗi IP tối đa 1 lượt/sản phẩm/đại sứ mỗi 10 phút
  const hk = `${req.ip}|${a.id}|${key}`; const last = clickHits.get(hk) || 0;
  if (Date.now() - last > 600000) { clickHits.set(hk, Date.now()); if (clickHits.size > 20000) clickHits.clear(); try { portal.logClick(a, t ? t.product.key : null, { landing: t ? t.landing : false }); } catch (e) { console.error('click', e.message); } }
  res.setHeader('Set-Cookie', `ams_ref=${encodeURIComponent(a.code)}; Path=/; Max-Age=${30 * 86400}; SameSite=Lax`);
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, t ? t.url : `/dang-ky-tu-van.html?ref=${encodeURIComponent(a.code)}`);
});
setInterval(() => { try { require('./lib/domain').runJobs(); } catch (e) { console.error('jobs', e.message); } }, 15 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Generic CRUD factory
// ---------------------------------------------------------------------------
function createCRUDRoutes(router, resourceName, dataFile) {
  // GET all
  router.get(`/${resourceName}`, (_req, res) => {
    try {
      const items = readJSON(dataFile);
      res.json(items);
    } catch (err) {
      console.error(`❌ GET /${resourceName} error:`, err.message);
      res.status(500).json({ error: 'Không thể đọc dữ liệu' });
    }
  });

  // GET by id
  router.get(`/${resourceName}/:id`, (req, res) => {
    try {
      const items = readJSON(dataFile);
      const item = items.find((i) => i.id === req.params.id);
      if (!item) return res.status(404).json({ error: 'Không tìm thấy' });
      res.json(item);
    } catch (err) {
      console.error(`❌ GET /${resourceName}/:id error:`, err.message);
      res.status(500).json({ error: 'Không thể đọc dữ liệu' });
    }
  });

  // POST create
  router.post(`/${resourceName}`, (req, res) => {
    try {
      const items = readJSON(dataFile);
      const newItem = req.body;
      if (!newItem.id) {
        newItem.id = `${resourceName.slice(0, -1)}-${Date.now()}`;
      }
      items.push(newItem);
      writeJSON(dataFile, items);
      res.status(201).json(newItem);
    } catch (err) {
      console.error(`❌ POST /${resourceName} error:`, err.message);
      res.status(500).json({ error: 'Không thể tạo dữ liệu' });
    }
  });

  // PUT update
  router.put(`/${resourceName}/:id`, (req, res) => {
    try {
      const items = readJSON(dataFile);
      const idx = items.findIndex((i) => i.id === req.params.id);
      if (idx === -1) return res.status(404).json({ error: 'Không tìm thấy' });
      items[idx] = { ...items[idx], ...req.body, id: req.params.id };
      writeJSON(dataFile, items);
      res.json(items[idx]);
    } catch (err) {
      console.error(`❌ PUT /${resourceName}/:id error:`, err.message);
      res.status(500).json({ error: 'Không thể cập nhật dữ liệu' });
    }
  });

  // DELETE
  router.delete(`/${resourceName}/:id`, (req, res) => {
    try {
      let items = readJSON(dataFile);
      const idx = items.findIndex((i) => i.id === req.params.id);
      if (idx === -1) return res.status(404).json({ error: 'Không tìm thấy' });
      const deleted = items.splice(idx, 1)[0];
      writeJSON(dataFile, items);
      res.json({ message: 'Đã xóa thành công', item: deleted });
    } catch (err) {
      console.error(`❌ DELETE /${resourceName}/:id error:`, err.message);
      res.status(500).json({ error: 'Không thể xóa dữ liệu' });
    }
  });
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------
const apiRouter = express.Router();

// Never expose password hashes; hash on write
apiRouter.use('/admins', (req, res, next) => {
  const send = res.json.bind(res);
  res.json = (b) => send(Array.isArray(b) ? b.map(publicAdmin) : b && b.item ? { ...b, item: publicAdmin(b.item) } : b && b.id ? publicAdmin(b) : b);
  if (['POST', 'PUT'].includes(req.method) && req.body) {
    if (req.admin.role !== 'root') return res.status(403).json({ error: 'Chỉ root được quản lý admin' });
    const pw = req.body.password; delete req.body.password; delete req.body.password_hash;
    if (pw) req.body.password_hash = hashPassword(pw);
    else if (req.method === 'PUT') { const ex = readJSON('admins.json').find((a) => a.id === req.params.id || req.path.endsWith(a.id)); if (ex) req.body.password_hash = ex.password_hash; }
  }
  if (req.method === 'DELETE' && req.admin.role !== 'root') return res.status(403).json({ error: 'Chỉ root được quản lý admin' });
  next();
});

createCRUDRoutes(apiRouter, 'campaigns', 'campaigns.json');
createCRUDRoutes(apiRouter, 'leads', 'leads.json');
createCRUDRoutes(apiRouter, 'affiliates', 'affiliates.json');
createCRUDRoutes(apiRouter, 'contents', 'contents.json');
createCRUDRoutes(apiRouter, 'registrations', 'registrations.json');
createCRUDRoutes(apiRouter, 'admins', 'admins.json');

// Special: PATCH /api/leads/:id/status  — update lead status
apiRouter.patch('/leads/:id/status', (req, res) => {
  try {
    const { status, reject_reason } = req.body;
    const validStatuses = ['new', 'valid', 'rejected'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        error: `Trạng thái không hợp lệ. Chỉ chấp nhận: ${validStatuses.join(', ')}`,
      });
    }

    const leads = readJSON('leads.json');
    const idx = leads.findIndex((l) => l.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Không tìm thấy lead' });

    leads[idx].status = status;
    if (status === 'rejected') {
      leads[idx].reject_reason = reject_reason || null;
    } else {
      leads[idx].reject_reason = null;
    }

    writeJSON('leads.json', leads);
    res.json(leads[idx]);
  } catch (err) {
    console.error('❌ PATCH /leads/:id/status error:', err.message);
    res.status(500).json({ error: 'Không thể cập nhật trạng thái' });
  }
});

const PUBLIC_READ = /^\/(campaigns|contents)(\/[^/]+)?$/;
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/') || req.path.startsWith('/public/') || req.path.startsWith('/v2/') || req.path.startsWith('/agent/')) return next();
  if (req.method === 'GET' && PUBLIC_READ.test(req.path)) return next();
  return requireAuth(req, res, next);
}, apiRouter);

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

// Admin CMS — served at /admin
app.use('/admin', express.static(path.join(__dirname, 'public')));

// Fallback for admin SPA routes (e.g. /admin/campaigns, /admin/leads)
app.get('/admin/*', (_req, res) => {
  const indexPath = path.join(__dirname, 'public', 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send('Admin page not found');
  }
});

// Main AMS Affiliate site — served at root /
const MAIN_SITE_DIR = path.resolve(__dirname, '..');
app.use(express.static(MAIN_SITE_DIR, { index: 'index.html' }));

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║       AMS Affiliate Management System           ║');
  console.log('╠══════════════════════════════════════════════════╣');
  console.log(`║  🌐 Main site:  http://localhost:${PORT}/          ║`);
  console.log(`║  🔧 Admin CMS:  http://localhost:${PORT}/admin     ║`);
  console.log(`║  📡 API:        http://localhost:${PORT}/api       ║`);
  console.log('╚══════════════════════════════════════════════════╝');
  console.log('');
  console.log('📂 Data directory:', DATA_DIR);
  console.log('📂 Admin public: ', path.join(__dirname, 'public'));
  console.log('📂 Main site:    ', MAIN_SITE_DIR);
  console.log('');
});
