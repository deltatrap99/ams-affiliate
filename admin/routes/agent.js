// Agent self-service API (/api/agent): đăng nhập, Today View, tạo đơn nhanh, đội nhóm, contact, thông báo, QR.
const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const store = require('../lib/store');
const cfg = require('../lib/config');
const d = require('../lib/domain');
const portal = require('../lib/portal');
const { hashPassword, verifyPassword, parseCookies, limiter } = require('../lib/auth');

const TTL = 14 * 24 * 3600 * 1000; // PWA: giữ đăng nhập 14 ngày
const sessions = new Map(); // token -> { agentId, expires }
const loginOk = limiter(10, 15 * 60000);
const cookie = (v, age) => `ams_agent=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`;
const err = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res) => { try { res.json(fn(req, res)); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };

const norm = (s) => String(s || '').trim().toLowerCase();
const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^84/, '0');
function findByLogin(login) {
  const l = norm(login); const ph = normPhone(login);
  return store.read('agents').find((a) => a.code.toLowerCase() === l || a.email === l || (ph.length >= 9 && normPhone(a.phone) === ph));
}

const baseUrl = (req) => process.env.PUBLIC_BASE_URL || `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`;
const recruitLink = (req, a) => `${baseUrl(req)}/register-agent.html?upline=${encodeURIComponent(a.code)}`;

const router = express.Router();

router.post('/auth/login', (req, res) => {
  if (!loginOk(req.ip)) return res.status(429).json({ error: 'Thử lại sau ít phút' });
  const { login, password } = req.body || {};
  const a = findByLogin(login);
  // Cùng một thông báo cho mọi lỗi để không lộ tài khoản nào tồn tại.
  if (!a || !a.password_hash || !verifyPassword(password, a.password_hash)) return res.status(401).json({ error: 'Sai thông tin đăng nhập, hoặc tài khoản chưa được cấp mật khẩu. Liên hệ Agent Success để được cấp.' });
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { agentId: a.id, expires: Date.now() + TTL });
  res.setHeader('Set-Cookie', cookie(token, TTL / 1000));
  res.json({ ok: true, must_change_password: !!a.must_change_password });
});
router.post('/auth/logout', (req, res) => {
  sessions.delete(parseCookies(req).ams_agent);
  res.setHeader('Set-Cookie', cookie('', 0));
  res.json({ ok: true });
});

function requireAgent(req, res, next) {
  const s = sessions.get(parseCookies(req).ams_agent);
  if (!s || s.expires < Date.now()) return res.status(401).json({ error: 'Cần đăng nhập' });
  const a = store.read('agents').find((x) => x.id === s.agentId);
  if (!a) return res.status(401).json({ error: 'Cần đăng nhập' });
  req.agent = a; next();
}
router.use(requireAgent);

const meView = (a, req) => ({ ...d.publicAgent(a), avatar_url: portal.avatarUrl(a), ...(req ? { recruit_link: recruitLink(req, a) } : {}) });
router.get('/me', wrap((req) => meView(req.agent, req)));
// Hồ sơ: đổi ảnh đại diện (không cần mật khẩu), email và SĐT (cần mật khẩu hiện tại vì là thông tin đăng nhập)
router.patch('/me', wrap((req) => { const r = portal.updateProfile(req.agent.id, req.body); return { ...meView(r.agent, req), changed: r.changed }; }));
router.put('/me/avatar', wrap((req) => ({ avatar_url: portal.setAvatar(req.agent.id, req.body && req.body.data_url) })));
router.delete('/me/avatar', wrap((req) => portal.clearAvatar(req.agent.id)));
router.get('/avatar', (req, res) => {
  const f = portal.avatarFile(req.agent); if (!f) return res.status(404).end();
  res.setHeader('Content-Type', f.mime); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, max-age=86400'); res.sendFile(f.file);
});
router.post('/auth/change-password', wrap((req) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(current, req.agent.password_hash)) throw err(400, 'Mật khẩu hiện tại không đúng');
  if (String(next || '').length < 8) throw err(400, 'Mật khẩu mới tối thiểu 8 ký tự');
  const agents = store.read('agents'); const a = agents.find((x) => x.id === req.agent.id);
  a.password_hash = hashPassword(next); a.must_change_password = false; store.write('agents', agents);
  return { ok: true };
}));

router.get('/today', wrap((req) => { const t = d.agentToday(req.agent.id); t.me.recruit_link = recruitLink(req, req.agent); t.me.avatar_url = portal.avatarUrl(req.agent); t.portal = { ican: portal.portalConfig().ican_learning.visible }; t.me.sales_links = portal.agentSalesLinks(req.agent); return t; }));
router.put('/goal', wrap((req) => {
  const g = Math.round(Number(req.body && req.body.target));
  if (!(g >= 100000 && g <= 10000000000)) throw err(400, 'Mục tiêu không hợp lệ (tối thiểu 100.000đ)');
  const agents = store.read('agents'); agents.find((x) => x.id === req.agent.id).goal_monthly = g; store.write('agents', agents);
  return { ok: true, target: g };
}));

// Đơn hàng: luôn bị giới hạn trong đơn của chính đại sứ
router.get('/orders', wrap((req) => d.listOrders(req.query, req.agent.id)));
router.post('/orders', wrap((req, res) => {
  const body = { ...(req.body || {}), agent_id: req.agent.id }; delete body.agent_code;
  const o = d.createOrder(body, req.agent.id); res.status(o.deduplicated ? 200 : 201); return o;
}));
router.post('/orders/:id/complete-deposit', wrap((req) => {
  const o = store.read('orders').find((x) => x.id === req.params.id && x.agent_id === req.agent.id);
  if (!o) throw err(404, 'Không tìm thấy đơn');
  return d.completeDeposit(o.id, req.body);
}));
router.get('/catalog', wrap(() => {
  const cat = store.read('catalog'); const now = new Date().toISOString(); const cs = require('../lib/catalog-seed');
  return {
    groups: cfg.PRODUCT_GROUPS, period: (d.commissionTable(now) || {}).period || null, base_rate: (d.commissionTable(now) || {}).base_rate || null, note: (d.commissionTable(now) || {}).note || '',
    families: cs.FAMILIES.map(([group, list]) => ({ group, brand: cfg.PRODUCT_GROUPS[group], products: list })),
    lines: cat.lines.map((l) => ({ id: l.id, name: l.name, group: l.group, family: cs.familyOf(l.id), rate: d.commissionFor(100, l.id, now).rate, coef: d.commissionFor(100, l.id, now).coef, category: l.category, form: l.form, variants: cat.variants.filter((v) => v.line_id === l.id).map((v) => ({ id: v.id, name: v.name, price: v.price })) })),
  };
}));

router.get('/team', wrap((req) => d.agentTeam(req.agent.id)));
// Cây đội nhóm nhiều tầng (N-1, N-2, ...) của chính mình
router.get('/network', wrap((req) => { const t = d.orgTree(req.agent.id).roots[0]; return t ? { size: t.size, concentration: t.concentration, children: t.children } : { size: 0, children: [] }; }));
router.get('/leaderboard', wrap((req) => d.leaderboard({ month: /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : undefined }, new Date(), req.agent.id)));

// Contact tuyển dụng của chính mình
router.get('/contacts', wrap((req) => {
  const s = cfg.settings(); const now = new Date();
  const items = store.read('contacts').filter((c) => c.upline_id === req.agent.id && !c.expired).sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((c) => { const age = d.daysBetween(c.created_at, now); return { id: c.id, name: c.name, phone: c.phone, email: c.email, level: c.level, level_name: cfg.LEVELS[c.level], registered: !!c.agent_id, duplicate: !!c.duplicate_of, created_at: c.created_at, age_days: age, days_left: c.agent_id ? null : Math.max(0, s.leadExpiryDays - age) }; });
  return { total: items.length, items };
}));
router.post('/contacts', wrap((req, res) => { res.status(201); const c = d.createContact({ ...(req.body || {}), upline_code: req.agent.code, source: 'agent' }); return { id: c.id, duplicate: !!c.duplicate_of }; }));
router.patch('/contacts/:id', wrap((req) => {
  const c = store.read('contacts').find((x) => x.id === req.params.id && x.upline_id === req.agent.id);
  if (!c) throw err(404, 'Không tìm thấy contact');
  d.setContactLevel(c.id, req.body && req.body.level, 'Đại sứ cập nhật'); return { ok: true };
}));

// Khách hàng tiềm năng (L0 đến L6) của chính mình
router.get('/prospects', wrap((req) => {
  const items = store.read('prospects').filter((p) => p.agent_id === req.agent.id).sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((p) => ({ id: p.id, name: p.name, phone: p.phone, email: p.email, brand: cfg.PRODUCT_GROUPS[p.brand], family: p.family, source: d.PROSPECT_SOURCES[p.source] || p.source, level: p.level, level_name: cfg.CUSTOMER_LEVELS[p.level], duplicate: !!p.duplicate_of, created_at: p.created_at }));
  return { total: items.length, levels: cfg.CUSTOMER_LEVELS, items };
}));
router.post('/prospects', wrap((req, res) => { res.status(201); const p = d.createProspect({ ...(req.body || {}), agent_id: req.agent.id, source: 'manual' }, req.agent.id); return { id: p.id, duplicate: !!p.duplicate_of }; }));
router.patch('/prospects/:id', wrap((req) => { d.setProspectLevel(req.params.id, req.body && req.body.level, 'Đại sứ cập nhật', req.agent.id); return { ok: true }; }));

// Chiến dịch (theo thương hiệu, School Summit, Galaxy Elite Awards) và tài nguyên nội dung do admin cấu hình
router.get('/campaigns', wrap(() => portal.campaignsForAgent()));
router.get('/contents', wrap(() => portal.contentsForAgent()));

// ICAN Learning Platform: tạo tài khoản, kho tài khoản, thông tin học tập (chỉ thấy tài khoản do chính mình tạo)
router.post('/ican/accounts', wrap((req, res) => { const a = portal.createIcanAccount(req.agent, req.body); res.status(201); return a; }));
router.get('/ican/accounts', wrap((req) => portal.icanAccounts(req.agent.id, req.query)));
router.get('/ican/study', wrap((req) => portal.icanStudy(req.agent.id)));

// Thông báo
router.get('/notifications', wrap((req) => store.read('notifications').filter((n) => n.to === req.agent.id).slice(-100).reverse()));
router.post('/notifications/read', wrap((req) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids : null;
  const list = store.read('notifications'); let n = 0;
  for (const x of list) if (x.to === req.agent.id && !x.read && (!ids || ids.includes(x.id))) { x.read = true; n++; }
  store.write('notifications', list); return { marked: n };
}));

router.post('/notifications/unread', wrap((req) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids : [];
  const list = store.read('notifications'); let n = 0;
  for (const x of list) if (x.to === req.agent.id && x.read && ids.includes(x.id)) { x.read = false; n++; }
  store.write('notifications', list); return { marked: n };
}));

router.get('/library', wrap(() => store.read('library')));

// QR cá nhân (SVG) cho link giới thiệu hoặc link tuyển dụng
router.get('/qr.svg', async (req, res) => {
  try {
    const a = req.agent;
    const prod = req.query.p ? portal.agentSalesLinks(a).find((x) => x.key === req.query.p) : null;
    const target = req.query.t === 'recruit' ? recruitLink(req, a) : prod ? prod.url : a.affiliate_link;
    const svg = await QRCode.toString(target, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } });
    res.setHeader('Content-Type', 'image/svg+xml'); res.setHeader('Cache-Control', 'private, no-store'); res.send(svg);
  } catch (e) { res.status(500).json({ error: 'Không tạo được QR' }); }
});

module.exports = router;
