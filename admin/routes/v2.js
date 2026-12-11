const express = require('express');
const store = require('../lib/store');
const cfg = require('../lib/config');
const d = require('../lib/domain');
const portal = require('../lib/portal');

const can = (perm) => (req, res, next) => {
  const a = req.admin;
  if (a.role === 'root' || (a.permissions || []).includes('all') || (a.permissions || []).includes(perm)) return next();
  res.status(403).json({ error: 'Không đủ quyền' });
};
const canAny = (...perms) => (req, res, next) => {
  const a = req.admin;
  if (a.role === 'root' || (a.permissions || []).includes('all') || perms.some((p) => (a.permissions || []).includes(p))) return next();
  res.status(403).json({ error: 'Không đủ quyền' });
};
const wrap = (fn) => (req, res) => { try { res.json(fn(req, res)); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } };

/* Public (no auth): agent registration form */
const pub = express.Router();
const hits = new Map();
pub.post('/register-agent', (req, res) => {
  const rec = hits.get(req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 3600000) { rec.n = 0; rec.t = Date.now(); }
  if (++rec.n > 20) return res.status(429).json({ error: 'Thử lại sau' });
  hits.set(req.ip, rec);
  try { const a = portal.registerPublic(req.body || {}, req.ip); res.status(201).json({ code: a.code, affiliate_link: a.affiliate_link, level: a.level, can_login: !!a.password_hash }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
pub.post('/ldp-lead', (req, res) => {
  const rec = hits.get('l' + req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 3600000) { rec.n = 0; rec.t = Date.now(); }
  if (++rec.n > 30) return res.status(429).json({ error: 'Thử lại sau' });
  hits.set('l' + req.ip, rec);
  try { const c = d.createContact({ ...(req.body || {}), source: 'ldp' }); res.status(201).json({ ok: true, duplicate: !!c.duplicate_of }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
pub.post('/prospect', (req, res) => {
  const rec = hits.get('p' + req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 3600000) { rec.n = 0; rec.t = Date.now(); }
  if (++rec.n > 60) return res.status(429).json({ error: 'Thử lại sau' });
  hits.set('p' + req.ip, rec);
  try { const b = req.body || {}; const p = d.createProspect({ ...b, source: b.source === 'testsite' ? 'testsite' : 'landing' }); res.status(201).json({ ok: true, duplicate: !!p.duplicate_of }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
// Trang đăng ký tư vấn: tên đại sứ giới thiệu (chỉ họ tên và mã) và danh sách sản phẩm
pub.get('/ref-info', (req, res) => {
  const code = String(req.query.ref || '').trim().toUpperCase();
  const a = code ? store.read('agents').find((x) => x.code.toUpperCase() === code && x.link_active !== false) : null;
  res.json({ agent: a ? { code: a.code, name: a.name } : null, products: portal.SALES_PRODUCTS.map(({ key, brand, name }) => ({ key, brand, name })) });
});
pub.get('/meta', (_req, res) => res.json({ models: cfg.PARTNER_MODELS, ...portal.registerMeta() }));
pub.get('/terms', (_req, res) => res.json(portal.termsPublic()));

/* Authenticated admin API */
const api = express.Router();
api.get('/meta', (_req, res) => res.json({ levels: cfg.LEVELS, groups: cfg.PRODUCT_GROUPS, models: cfg.PARTNER_MODELS, statusLabels: d.STATUS_LABEL, settings: cfg.settings(), catalog: store.read('catalog'), commissionTable: d.commissionTable(new Date().toISOString()) }));

api.get('/agents', can('agents'), wrap((req) => {
  const q = req.query;
  let list = d.withStatus(store.read('agents'), store.read('orders')).map(d.publicAgent);
  const idx = Object.fromEntries(list.map((a) => [a.id, a]));
  if (q.status) list = list.filter((a) => a.status_layer === q.status);
  if (q.level) list = list.filter((a) => a.level === +q.level);
  if (q.model) list = list.filter((a) => a.model === q.model);
  if (q.q) { const t = q.q.toLowerCase(); list = list.filter((a) => [a.name, a.code, a.phone, a.email].some((v) => String(v || '').toLowerCase().includes(t))); }
  const counts = {};
  for (const a of d.withStatus(store.read('agents'), store.read('orders'))) counts[a.status_layer] = (counts[a.status_layer] || 0) + 1;
  return { total: list.length, counts, items: list.map((a) => ({ ...a, level_name: cfg.LEVELS[a.level], upline_name: idx[a.upline_id]?.name || null })) };
}));
api.post('/agents', can('agents'), wrap((req, res) => { res.status(201); return d.publicAgent(d.registerAgent(req.body || {})); }));
api.patch('/agents/:id', can('agents'), wrap((req) => {
  const agents = store.read('agents'); const a = agents.find((x) => x.id === req.params.id);
  if (!a) { const e = new Error('Không tìm thấy'); e.status = 404; throw e; }
  for (const k of ['province', 'support_id', 'model', 'link_active']) if (k in req.body) a[k] = req.body[k];
  if ('level' in req.body) { const l = +req.body.level; if (l >= 0 && l <= 9) { a.level = l; a.level_history = [...(a.level_history || []), { level: l, at: new Date().toISOString(), reason: 'Admin cập nhật' }]; } }
  store.write('agents', agents); return d.publicAgent(a);
}));
// Cấp mật khẩu tạm cho đại sứ (hiển thị một lần; bắt buộc đổi ở lần đăng nhập đầu)
api.post('/agents/:id/reset-password', can('agents'), wrap((req) => {
  const agents = store.read('agents'); const a = agents.find((x) => x.id === req.params.id);
  if (!a) { const e = new Error('Không tìm thấy'); e.status = 404; throw e; }
  const temp = require('crypto').randomBytes(6).toString('base64url');
  a.password_hash = require('../lib/auth').hashPassword(temp); a.must_change_password = true; store.write('agents', agents);
  return { code: a.code, login: a.code, temp_password: temp };
}));

api.get('/orders', can('orders'), wrap((req) => d.listOrders(req.query)));
api.post('/orders', can('orders'), wrap((req, res) => { res.status(201); return d.createOrder(req.body || {}, req.admin.id); }));
api.post('/orders/:id/complete-deposit', can('orders'), wrap((req) => d.completeDeposit(req.params.id, req.body)));
api.post('/orders/:id/cancel', can('orders'), wrap((req) => {
  const orders = store.read('orders'); const o = orders.find((x) => x.id === req.params.id);
  if (!o) { const e = new Error('Không tìm thấy đơn'); e.status = 404; throw e; }
  if (o.status === 'paid') { const e = new Error('Đơn đã thanh toán, không thể huỷ'); e.status = 400; throw e; }
  o.status = 'cancelled'; store.write('orders', orders); return o;
}));

// Realtime exports (CSV, UTF-8 BOM for Excel)
const csv = (res, name, body) => { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`); res.send(body); };
api.get('/export/orders.csv', can('orders'), (req, res) => {
  const r = d.listOrders({ ...req.query, page: 1, size: 100000 });
  csv(res, 'don-hang', d.toCSV(r.items, [['id', 'Mã đơn'], [(o) => o.customer.name, 'Khách hàng'], [(o) => o.customer.phone, 'SĐT'], [(o) => o.customer.email, 'Email'], ['product_name', 'Sản phẩm'], [(o) => cfg.PRODUCT_GROUPS[o.product_group], 'Nhóm SP'], ['order_type', 'Loại đơn'], ['amount', 'Doanh thu'], ['deposit_amount', 'Tiền cọc'], ['status', 'Trạng thái'], ['voucher', 'Voucher'], ['agent_code', 'Mã đại sứ'], ['created_at', 'Ngày tạo'], ['paid_at', 'Ngày thanh toán'], ['line_name', 'Dòng SP'], ['commission_rate', '% hoa hồng'], ['commission_estimated', 'Hoa hồng tạm tính']]));
});
api.get('/export/agents.csv', can('agents'), (_req, res) => {
  const items = d.withStatus(store.read('agents'), store.read('orders'));
  csv(res, 'thanh-vien', d.toCSV(items, [['code', 'Mã'], ['name', 'Họ tên'], ['phone', 'SĐT'], ['email', 'Email'], ['province', 'Tỉnh/Thành'], ['model', 'Mô hình'], [(a) => 'L' + a.level + ' ' + cfg.LEVELS[a.level], 'Level'], [(a) => d.STATUS_LABEL[a.status_layer] || '', 'Status Layer'], ['registered_at', 'Ngày đăng ký'], ['last_paid_at', 'Đơn gần nhất']]));
});

api.get('/contacts', can('agents'), wrap((req) => {
  let list = store.read('contacts'); const q = req.query; const ag = Object.fromEntries(store.read('agents').map((a) => [a.id, a]));
  if (q.level !== undefined && q.level !== '') list = list.filter((c) => c.level === +q.level);
  if (q.dup === '1') list = list.filter((c) => c.duplicate_of);
  if (q.expired === '1') list = list.filter((c) => c.expired && !c.agent_id);
  if (q.q) { const t = q.q.toLowerCase(); list = list.filter((c) => [c.name, c.phone, c.email].some((v) => String(v || '').toLowerCase().includes(t))); }
  return { total: list.length, items: list.sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => ({ ...c, upline_name: ag[c.upline_id]?.name || null })) };
}));
api.post('/contacts', can('agents'), wrap((req, res) => { res.status(201); return d.createContact({ ...req.body, source: req.body.source || 'manual' }); }));
// Khách hàng tiềm năng (Kho Contact Tuyển sinh): nhập từ LDP, testsite, CRM
api.get('/prospects', can('agents', 'orders'), wrap((req) => { const f = req.query.family; return store.read('prospects').filter((p) => !f || p.family === f).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 500); }));
api.post('/prospects', can('agents'), wrap((req, res) => { res.status(201); return d.createProspect(req.body || {}, req.admin && req.admin.id); }));
api.patch('/prospects/:id', can('agents'), wrap((req) => d.setProspectLevel(req.params.id, req.body && req.body.level, 'Admin cập nhật')));
api.patch('/contacts/:id', can('agents'), wrap((req) => d.setContactLevel(req.params.id, req.body.level, 'Admin cập nhật')));
api.post('/jobs/run', can('all'), wrap(() => d.runJobs()));
api.get('/dashboard/new-agents', can('agents'), wrap(() => d.newAgentDashboard()));
api.get('/reports/revenue-by-group', can('orders'), wrap((req) => d.revenueByGroup(req.query)));
api.post('/agents/batch-level', can('agents'), wrap((req) => d.batchLevel(req.body.csv, req.admin.username)));
api.get('/org', can('agents'), wrap((req) => d.orgTree(req.query.root || null)));
api.get('/reports/funnel', can('agents'), wrap((req) => d.funnelReport(req.query)));
api.get('/reports/leaderboard', canAny('orders', 'agents'), wrap((req) => d.leaderboard(req.query)));
api.post('/notifications/broadcast', can('agents'), wrap((req, res) => { if (!req.body.dry_run) res.status(201); return d.broadcast(req.body || {}, req.admin.username); }));
api.get('/broadcasts', can('agents'), wrap(() => store.read('broadcasts').slice(-50).reverse()));
api.get('/library', wrap(() => store.read('library')));
api.post('/library/:kind', can('content'), wrap((req, res) => {
  const lib = store.read('library'); const k = req.params.kind;
  if (!['scripts', 'slides'].includes(k)) { const e = new Error('Loại không hợp lệ'); e.status = 400; throw e; }
  if (!req.body.title) { const e = new Error('Cần tiêu đề'); e.status = 400; throw e; }
  const item = { id: store.uid(k.slice(0, 2)), ...req.body, created_at: new Date().toISOString() }; lib[k].push(item); store.write('library', lib); res.status(201); return item;
}));
api.delete('/library/:kind/:id', can('content'), wrap((req) => { const lib = store.read('library'); lib[req.params.kind] = (lib[req.params.kind] || []).filter((x) => x.id !== req.params.id); store.write('library', lib); return { ok: true }; }));
api.get('/notifications', wrap((req) => store.read('notifications').filter((n) => n.to === req.admin.id).slice(-50).reverse()));
// Catalog admin: import biến thể (CSV: line_id,name,price,sessions) và cập nhật bảng hệ số kỳ mới
api.post('/catalog/import', can('all'), wrap((req) => {
  const cat = store.read('catalog'); let n = 0;
  for (const raw of String(req.body.csv || '').split(/\r?\n/)) {
    const cells = raw.split(',').map((x) => x.trim()); if (!cells[0] || /^line_id$/i.test(cells[0])) continue;
    const [line_id, name, price, sessions] = cells;
    if (!cat.lines.some((l) => l.id === line_id) || !name || !(+price > 0)) { const e = new Error(`Dòng không hợp lệ: ${raw}`); e.status = 400; throw e; }
    const id = req.body.prefix ? req.body.prefix + '-' + (cat.variants.length + 1) : 'v-' + (cat.variants.length + 1);
    cat.variants.push({ id, line_id, name, price: +price, sessions: +sessions || null }); n++;
  }
  store.write('catalog', cat); return { imported: n, total: cat.variants.length };
}));
api.put('/commission-tables/:period', can('all'), wrap((req) => {
  const t = store.read('commission_tables').filter((x) => x.period !== req.params.period);
  t.push({ ...req.body, period: req.params.period }); store.write('commission_tables', t); return { ok: true, periods: t.map((x) => x.period) };
}));
api.put('/settings', can('all'), wrap((req) => { store.write('settings', { ...store.read('settings', {}), ...req.body }); return cfg.settings(); }));


/* Cổng Đại sứ: cấu hình hiển thị, Galaxy Elite Awards, tài khoản ICAN Learning */
api.get('/portal', can('content'), wrap(() => ({ config: portal.portalConfig(), awards: portal.awards(), award_types: portal.AWARD_TYPES, ican_products: portal.ICAN_PRODUCTS, sales_products: portal.SALES_PRODUCTS })));
api.put('/portal', can('content'), wrap((req) => portal.savePortal(req.body)));
api.post('/elite-awards', can('content'), wrap((req, res) => { res.status(201); return portal.createAward(req.body); }));
api.put('/elite-awards/:id', can('content'), wrap((req) => portal.updateAward(req.params.id, req.body)));
api.delete('/elite-awards/:id', can('content'), wrap((req) => portal.deleteAward(req.params.id)));
api.get('/ican-learning', can('agents'), wrap(() => portal.icanAll()));

module.exports = { pub, api };
