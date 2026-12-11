const store = require('./store');
const cfg = require('./config');
const { hashPassword } = require('./auth');
const catalogSeed = require('./catalog-seed');

const DAY = 86400000;
const daysBetween = (a, b) => Math.floor((new Date(b) - new Date(a)) / DAY);

/* ---------- Agent Status Layer ---------- */
// New: registered (L4+) within newWindowDays and no paid order yet.
// Core: paid order within atRiskDays. At-risk: last paid order atRiskDays..inactiveDays ago.
// Inactive: inactiveDays..churnedDays. Churned: > churnedDays (or never ordered and registered > churnedDays ago).
function agentStatus(agent, lastPaidAt, now = new Date()) {
  const s = cfg.settings().status;
  if (agent.level < 4) return null; // not an agent yet (L0-L3 are contacts)
  const sinceReg = daysBetween(agent.registered_at, now);
  if (!lastPaidAt) return sinceReg <= s.newWindowDays ? 'new' : sinceReg > s.churnedDays ? 'churned' : sinceReg > s.inactiveDays ? 'inactive' : 'at_risk';
  const d = daysBetween(lastPaidAt, now);
  if (d < s.atRiskDays) return 'core';
  if (d < s.inactiveDays) return 'at_risk';
  if (d <= s.churnedDays) return 'inactive';
  return 'churned';
}
const STATUS_LABEL = { new: 'New', core: 'Core', at_risk: 'At-risk', inactive: 'Inactive', churned: 'Churned' };

function lastPaidMap(orders) {
  const m = {};
  for (const o of orders) if (o.status === 'paid' && o.paid_at && (!m[o.agent_id] || o.paid_at > m[o.agent_id])) m[o.agent_id] = o.paid_at;
  return m;
}
function withStatus(agents, orders, now) {
  const last = lastPaidMap(orders);
  return agents.map((a) => ({ ...a, last_paid_at: last[a.id] || null, status_layer: agentStatus(a, last[a.id], now) }));
}

/* ---------- Commission ----------
   Hoa hồng = giá trị đơn x Tổng % hoa hồng của dòng sản phẩm trong bảng hệ số của kỳ (tháng) tạo đơn.
   Bảng kỳ gần nhất không muộn hơn tháng của đơn được dùng. Dòng 'n/a' => 0. */
function commissionTable(dateISO) {
  const period = String(dateISO).slice(0, 7);
  const tables = store.read('commission_tables').filter((t) => t.period <= period).sort((a, b) => b.period.localeCompare(a.period));
  return tables[0] || null;
}
function commissionFor(amount, lineId, dateISO = new Date().toISOString()) {
  const t = commissionTable(dateISO);
  const e = t && t.lines[lineId];
  if (!e || e.total_rate == null) return { amount: 0, rate: null, coef: null, period: t ? t.period : null, note: 'Sản phẩm chưa có hệ số (n/a)' };
  return { amount: Math.round((amount * e.total_rate) / 100), rate: e.total_rate, coef: e.coef, period: t.period, note: null };
}

/* ---------- Notifications / email outbox (adapter: real SendGrid/FCM plug in here) ---------- */
function notify({ to, channel = ['app'], type, title, body, link }) {
  const list = store.read('notifications');
  const n = { id: store.uid('nt'), to, channel, type, title, body, link: link || null, created_at: new Date().toISOString(), read: false, delivered: { app: true, email: 'queued' } };
  list.push(n);
  store.write('notifications', list);
  return n;
}

/* ---------- Lifecycle ---------- */
function setLevel(agent, level, reason) {
  if (agent.level >= level) return false;
  agent.level = level;
  agent.level_history = [...(agent.level_history || []), { level, at: new Date().toISOString(), reason }];
  return true;
}
function agentDevUsers() { return store.read('admins').filter((a) => (a.permissions || []).includes('all') || (a.permissions || []).includes('agent_dev')).map((a) => a.id); }

const TERMS_VERSION = 'ams-2026-12';
const AVATAR_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
// Form đăng ký công khai (như hệ thống cũ): Họ, Tên, giới tính, ngày sinh, CCCD, SĐT 1-2, nghề nghiệp, ảnh, đồng ý điều khoản.
function normalizeRegistration(input) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  const x = { ...input };
  const last = String(x.last_name || '').trim(); const first = String(x.first_name || '').trim();
  if (!last) throw bad('Vui lòng nhập họ'); if (!first) throw bad('Vui lòng nhập tên');
  x.name = `${last} ${first}`.replace(/\s+/g, ' ');
  if (!['male', 'female', 'other'].includes(x.gender)) throw bad('Vui lòng chọn giới tính');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.dob || '')) || isNaN(new Date(x.dob))) throw bad('Vui lòng nhập ngày sinh');
  const age = (Date.now() - new Date(x.dob)) / (365.25 * 86400000);
  if (age < 16 || age > 100) throw bad('Ngày sinh không hợp lệ (đại sứ từ 16 tuổi)');
  x.id_number = String(x.id_number || '').replace(/\s/g, '');
  if (!/^(\d{9}|\d{12})$/.test(x.id_number)) throw bad('Số CMT/CCCD gồm 9 hoặc 12 chữ số');
  const phone = (v) => { let d = String(v || '').replace(/[^\d]/g, ''); if (d.startsWith('84')) d = '0' + d.slice(2); if (d && !d.startsWith('0')) d = '0' + d; return d; };
  x.phone = phone(x.phone); if (!/^0\d{9,10}$/.test(x.phone)) throw bad('Số điện thoại 1 không hợp lệ');
  x.phone2 = phone(x.phone2); if (x.phone2 && !/^0\d{9,10}$/.test(x.phone2)) throw bad('Số điện thoại 2 không hợp lệ');
  if (x.phone2 === x.phone) x.phone2 = '';
  if (x.has_upline === 'yes' && !String(x.upline || '').trim()) throw bad('Bạn đã chọn có đại sứ cấp trên, vui lòng nhập mã đại sứ giới thiệu');
  if (x.avatar && (!AVATAR_RE.test(String(x.avatar)) || String(x.avatar).length > 400000)) throw bad('Ảnh đại diện không hợp lệ hoặc quá lớn');
  if (x.password !== x.password_confirm) throw bad('Mật khẩu xác nhận không khớp');
  if (!x.password || String(x.password).length < 8) throw bad('Mật khẩu tối thiểu 8 ký tự');
  if (x.terms_accepted !== true && x.terms_accepted !== 'true') throw bad('Vui lòng đọc và đồng ý Điều khoản dịch vụ');
  if (store.read('agents').some((a) => a.id_number && a.id_number === x.id_number)) { const e = new Error('Số CMT/CCCD đã được đăng ký'); e.status = 409; throw e; }
  return x;
}

function registerAgent(input) {
  const need = (k, label) => { if (!String(input[k] || '').trim()) { const e = new Error(`Vui lòng nhập ${label}`); e.status = 400; throw e; } };
  need('name', 'họ và tên'); need('phone', 'số điện thoại'); need('email', 'email'); need('province', 'Tỉnh/Thành');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) { const e = new Error('Email không hợp lệ'); e.status = 400; throw e; }
  const agents = store.read('agents');
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.replace(/\s/g, '');
  if (agents.some((a) => a.email === email || a.phone === phone)) { const e = new Error('Email hoặc SĐT đã được đăng ký'); e.status = 409; throw e; }
  if (input.password != null && String(input.password) !== '' && String(input.password).length < 8) { const e = new Error('Mật khẩu tối thiểu 8 ký tự'); e.status = 400; throw e; }
  let upline = null;
  if (input.upline) {
    const q = String(input.upline).trim().toLowerCase();
    upline = agents.find((a) => a.code.toLowerCase() === q || a.name.toLowerCase() === q);
    if (!upline) { const e = new Error('Không tìm thấy upline. Nhập đúng Họ-Tên hoặc mã đại sứ.'); e.status = 400; throw e; }
  }
  const model = cfg.PARTNER_MODELS[input.model] ? input.model : 'fullstack';
  const now = new Date().toISOString();
  const code = 'GE-' + String(10000 + agents.length + 1);
  const agent = {
    id: store.uid('ag'), code, name: input.name.trim(), email, phone, province: input.province.trim(),
    model, upline_id: upline ? upline.id : null, level: 0, registered_at: now, joined_at: now,
    // PRD P0: affiliate link is active immediately at L4, no waiting for Support allocation.
    affiliate_link: `https://ams.galaxyedu.vn/r/${code}`, link_active: true, support_id: null, level_history: [],
    password_hash: input.password ? hashPassword(input.password) : null, must_change_password: false,
  };
  for (const k of ['first_name', 'last_name', 'gender', 'dob', 'id_number', 'phone2', 'occupation', 'avatar']) if (input[k]) agent[k] = String(input[k]).trim();
  if (input.terms_accepted === true || input.terms_accepted === 'true') { agent.terms_accepted_at = now; agent.terms_version = TERMS_VERSION; }
  setLevel(agent, 4, 'Đăng ký mã thành công');
  agents.push(agent);
  store.write('agents', agents);
  const contacts = store.read('contacts');
  const ct = contacts.find((x) => !x.agent_id && (x.phone === phone || x.email === email));
  if (ct) { ct.agent_id = agent.id; ct.level = 4; ct.history.push({ level: 4, at: now, reason: 'Đăng ký mã' }); store.write('contacts', contacts); if (!agent.upline_id && ct.upline_id) { agent.upline_id = ct.upline_id; store.write('agents', agents); } }
  notify({ to: agent.id, channel: ['app', 'email'], type: 'welcome', title: 'Chào mừng bạn đến AMS', body: `Mã đại sứ của bạn là ${code}. Link giới thiệu đã hoạt động: ${agent.affiliate_link}`, link: '/agent/home' });
  if (upline) notify({ to: upline.id, channel: ['app', 'email'], type: 'downline_joined', title: 'Đại sứ mới gia nhập đội của bạn', body: `${agent.name} (${code}) vừa đăng ký.` });
  for (const id of agentDevUsers()) notify({ to: id, type: 'new_agent', title: 'Agent mới (L4)', body: `${agent.name} - ${agent.province} - ${code}` });
  return agent;
}

function createOrder(input, actor) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  const agents = store.read('agents');
  const agent = agents.find((a) => a.id === input.agent_id || a.code === input.agent_code);
  if (!agent) throw bad('Không tìm thấy đại sứ');
  const cat = store.read('catalog');
  let variant = input.product_id ? cat.variants.find((p) => p.id === input.product_id) : null;
  const line = cat.lines.find((l) => l.id === (variant ? variant.line_id : input.line_id));
  if (!line) throw bad('Không tìm thấy sản phẩm');
  if (!variant && !(Number(input.amount) > 0)) throw bad('Sản phẩm chưa có giá niêm yết, hãy nhập giá trị đơn');
  const product = { id: variant ? variant.id : line.id, name: variant ? variant.name : line.name, group: line.group, kind: /self/i.test(line.form) && !/live/i.test(line.form) ? 'self_learn' : 'live', price: variant ? variant.price : 0 };
  const c = input.customer || {};
  if (!String(c.name || '').trim() || !String(c.phone || '').trim()) throw bad('Cần tên và SĐT khách hàng');
  const type = input.type === 'deposit' ? 'deposit' : 'full';
  const amount = Number(input.amount ?? product.price);
  if (!(amount > 0)) throw bad('Giá trị đơn không hợp lệ');
  let deposit = 0;
  if (type === 'deposit') {
    deposit = Number(input.deposit_amount);
    if (!(deposit > 0 && deposit < amount)) throw bad('Tiền cọc phải lớn hơn 0 và nhỏ hơn giá trị đơn');
  }
  const now = new Date().toISOString();
  const orders = store.read('orders');
  // Offline-first clients retry with the same client_ref: return the existing order instead of duplicating it.
  const ref = input.client_ref ? String(input.client_ref).slice(0, 64) : null;
  if (ref) { const dup = orders.find((o) => o.client_ref === ref && o.agent_id === agent.id); if (dup) return { ...dup, deduplicated: true }; }
  const order = {
    client_ref: ref,
    id: 'DH' + String(10000 + orders.length + 1), agent_id: agent.id, agent_code: agent.code,
    customer: { name: c.name.trim(), phone: String(c.phone).replace(/\s/g, ''), email: (c.email || '').trim() },
    product_id: product.id, product_name: product.name, product_group: product.group, product_kind: product.kind, line_id: line.id, line_name: line.name, family: catalogSeed.familyOf(line.id),
    order_type: type, amount, deposit_amount: deposit, paid_amount: type === 'full' ? amount : deposit,
    status: type === 'full' ? 'paid' : 'deposited', voucher: (input.voucher || '').trim() || null,
    created_at: now, approved_at: null, paid_at: type === 'full' ? now : null,
    due_at: type === 'deposit' ? new Date(Date.now() + cfg.settings().depositDueDays * DAY).toISOString() : null,
    created_by: actor || agent.id,
  };
  const cm = commissionFor(amount, line.id, now);
  order.commission_estimated = cm.amount; order.commission_rate = cm.rate; order.commission_coef = cm.coef; order.commission_period = cm.period; order.commission_note = cm.note;
  orders.push(order);
  store.write('orders', orders);
  linkProspectPurchase(order);
  if (order.status === 'paid') afterPaid(order);
  return order;
}

// "Hoàn thiện cọc": same flow, completes a deposit order.
function completeDeposit(id, input = {}) {
  const orders = store.read('orders');
  const o = orders.find((x) => x.id === id);
  if (!o) { const e = new Error('Không tìm thấy đơn'); e.status = 404; throw e; }
  if (o.status !== 'deposited') { const e = new Error('Đơn không ở trạng thái Cọc'); e.status = 400; throw e; }
  const rest = o.amount - o.deposit_amount;
  const pay = Number(input.amount ?? rest);
  if (pay < rest) { const e = new Error(`Cần thanh toán đủ phần còn lại: ${rest}`); e.status = 400; throw e; }
  o.paid_amount = o.amount; o.status = 'paid'; o.paid_at = new Date().toISOString(); o.due_at = null;
  store.write('orders', orders);
  afterPaid(o);
  return o;
}

function afterPaid(order) {
  const agents = store.read('agents');
  const agent = agents.find((a) => a.id === order.agent_id);
  if (!agent) return;
  const paid = store.read('orders').filter((o) => o.agent_id === agent.id && o.status === 'paid');
  let changed = false;
  if (paid.length === 1 && setLevel(agent, 7, 'Đơn đầu tiên')) {
    changed = true;
    notify({ to: agent.id, channel: ['app', 'email'], type: 'first_sale', title: 'Chúc mừng đơn đầu tiên!', body: `Hoa hồng tạm tính ${order.commission_estimated.toLocaleString('vi-VN')}đ. Nhớ hoàn tất ký hợp đồng.` });
  }
  const up = agents.find((a) => a.id === agent.upline_id);
  if (up && setLevel(up, 8, `N-1 ${agent.code} phát sinh doanh số`)) {
    changed = true;
    notify({ to: up.id, channel: ['app', 'email'], type: 'team_builder', title: 'Bạn đã lên Team Builder', body: `${agent.name} vừa phát sinh doanh số đầu tiên.` });
  }
  if (changed) store.write('agents', agents);
}

/* ---------- Kho Contact Tuyển dụng (L0-L3 trước khi đăng ký mã) ---------- */
const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^84/, '0');
function createContact(input) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  if (!String(input.name || '').trim()) throw bad('Vui lòng nhập họ tên');
  const phone = normPhone(input.phone);
  const email = String(input.email || '').trim().toLowerCase();
  if (phone.length < 9 && !email) throw bad('Cần SĐT hoặc email');
  const contacts = store.read('contacts');
  const agents = store.read('agents');
  const dupContact = contacts.find((x) => !x.expired && ((phone && x.phone === phone) || (email && x.email === email)));
  const dupAgent = agents.find((a) => (phone && normPhone(a.phone) === phone) || (email && a.email === email));
  const upline = input.upline_code ? agents.find((a) => a.code.toLowerCase() === String(input.upline_code).trim().toLowerCase()) : null;
  const now = new Date().toISOString();
  const c = {
    id: store.uid('ct'), name: input.name.trim(), phone, email, source: input.source || 'manual', upline_id: upline ? upline.id : null,
    level: 0, created_at: now, agent_id: null, history: [{ level: 0, at: now, reason: 'Điền landing page tuyển dụng' }],
    duplicate_of: dupAgent ? { type: 'agent', id: dupAgent.id, name: dupAgent.name } : dupContact ? { type: 'contact', id: dupContact.id, name: dupContact.name } : null,
  };
  contacts.push(c); store.write('contacts', contacts);
  if (!c.duplicate_of && upline) notify({ to: upline.id, channel: ['app'], type: 'new_lead_l0', title: 'Có contact tuyển dụng mới', body: `${c.name} vừa điền landing page tuyển dụng qua link của bạn.` });
  return c;
}
function setContactLevel(id, level, reason = 'Cập nhật') {
  const contacts = store.read('contacts'); const c = contacts.find((x) => x.id === id);
  if (!c) { const e = new Error('Không tìm thấy contact'); e.status = 404; throw e; }
  level = +level; if (!(level >= 0 && level <= 3)) { const e = new Error('Contact chỉ ở L0-L3'); e.status = 400; throw e; }
  c.level = level; c.history.push({ level, at: new Date().toISOString(), reason }); store.write('contacts', contacts); return c;
}


/* ---------- Khách hàng tiềm năng (Kho Contact Tuyển sinh): L0 từ landing page, testsite, CRM; L5 hoàn thành học thử hoặc đánh giá năng lực ---------- */
const PROSPECT_SOURCES = { landing: 'Landing page', testsite: 'Testsite', crm: 'CRM', manual: 'Nhập tay' };
function createProspect(input, actor) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  if (!String(input.name || '').trim()) throw bad('Vui lòng nhập họ tên');
  const phone = normPhone(input.phone); const email = String(input.email || '').trim().toLowerCase();
  if (phone.length < 9 && !email) throw bad('Cần SĐT hoặc email');
  const family = String(input.family || '').trim();
  const fam = catalogSeed.FAMILIES.find(([, l]) => l.includes(family));
  if (!fam) throw bad('Sản phẩm không hợp lệ');
  const agents = store.read('agents');
  const owner = input.agent_code ? agents.find((a) => a.code.toLowerCase() === String(input.agent_code).trim().toLowerCase()) : agents.find((a) => a.id === input.agent_id);
  const list = store.read('prospects');
  const dup = list.find((x) => x.family === family && ((phone && x.phone === phone) || (email && x.email === email)));
  const now = new Date().toISOString();
  const source = PROSPECT_SOURCES[input.source] ? input.source : 'manual';
  const p = { id: store.uid('pr'), name: input.name.trim(), phone, email, brand: fam[0], family, source, agent_id: owner ? owner.id : null, level: 0, created_at: now,
    history: [{ level: 0, at: now, reason: PROSPECT_SOURCES[source] }], duplicate_of: dup ? dup.id : null, created_by: actor || null };
  list.push(p); store.write('prospects', list);
  if (owner && !dup) notify({ to: owner.id, channel: ['app'], type: 'new_prospect', title: 'Có khách hàng tiềm năng mới', body: `${p.name} vừa đăng ký ${family} qua ${PROSPECT_SOURCES[source]}.` });
  return p;
}
function setProspectLevel(id, level, reason = 'Cập nhật', ownerId = null) {
  const list = store.read('prospects'); const p = list.find((x) => x.id === id && (!ownerId || x.agent_id === ownerId));
  if (!p) { const e = new Error('Không tìm thấy khách hàng'); e.status = 404; throw e; }
  level = +level; if (!(level >= 0 && level <= 5)) { const e = new Error('Chỉ cập nhật thủ công từ L0 đến L5'); e.status = 400; throw e; }
  p.level = level; p.history.push({ level, at: new Date().toISOString(), reason }); store.write('prospects', list); return p;
}
// Khi đại sứ tạo đơn cho đúng khách hàng tiềm năng (cùng SĐT, cùng sản phẩm) thì khách lên L6 Đã mua.
function linkProspectPurchase(order) {
  const list = store.read('prospects'); const ph = normPhone(order.customer.phone); const fam = order.family;
  const p = list.find((x) => x.agent_id === order.agent_id && x.phone === ph && x.family === fam && x.level < 6);
  if (!p) return;
  p.level = 6; p.history.push({ level: 6, at: new Date().toISOString(), reason: 'Đã có đơn ' + order.id }); store.write('prospects', list);
}
const descendantsOf = (agents, id) => {
  const kids = {}; for (const a of agents) if (a.upline_id) (kids[a.upline_id] = kids[a.upline_id] || []).push(a);
  const out = []; const seen = new Set([id]); const q = [id];
  while (q.length) for (const k of kids[q.shift()] || []) if (!seen.has(k.id)) { seen.add(k.id); out.push(k); q.push(k.id); }
  return out;
};
function prospectStats(list, ym) {
  const rows = catalogSeed.FAMILIES.flatMap(([brand, fams]) => fams.map((family) => ({ brand: cfg.PRODUCT_GROUPS[brand], group: brand, family, l0: 0, l5: 0 })));
  const by = Object.fromEntries(rows.map((r) => [r.family, r]));
  let l0 = 0, l5 = 0;
  for (const p of list) {
    const r = by[p.family]; if (!r || p.duplicate_of) continue;
    if (vnMonth(p.created_at) === ym) { r.l0++; l0++; }
    if (p.history.some((h) => h.level >= 5 && vnMonth(h.at) === ym)) { r.l5++; l5++; }
  }
  return { l0, l5, cr: l0 ? Math.round((l5 / l0) * 1000) / 10 : null, rows };
}
function agentReports(agentId, now = new Date()) {
  const agents = store.read('agents'); const orders = store.read('orders'); const ym = vnMonth(now.toISOString());
  const tree = withStatus(descendantsOf(agents, agentId), orders, now);
  const ids = new Set([agentId, ...tree.map((a) => a.id)]);
  const prospects = store.read('prospects');
  const rev = (set) => orders.filter((o) => set.has(o.agent_id) && o.status === 'paid' && o.paid_at && vnMonth(o.paid_at) === ym).reduce((x, o) => x + o.amount, 0);
  const teamIds = new Set(tree.map((a) => a.id));
  const active = tree.filter((a) => a.status_layer === 'core');
  return {
    month: ym,
    prospects: { me: prospectStats(prospects.filter((p) => p.agent_id === agentId), ym), team: prospectStats(prospects.filter((p) => ids.has(p.agent_id)), ym) },
    network: {
      total: tree.length, direct: tree.filter((a) => a.upline_id === agentId).length,
      new_this_month: tree.filter((a) => vnMonth(a.registered_at) === ym).length, active: active.length,
      active_rate: tree.length ? Math.round((active.length / tree.length) * 100) : 0,
      personal_revenue: rev(new Set([agentId])), team_revenue: rev(teamIds),
    },
  };
}

/* ---------- Scheduled jobs (idempotent; gọi định kỳ + thủ công) ---------- */
function runJobs(now = new Date()) {
  const s = cfg.settings(); const out = { dueSoon: 0, staleContacts: 0, expiringContacts: 0, expiredContacts: 0 };
  const orders = store.read('orders'); let oc = false;
  for (const o of orders) {
    if (o.status === 'deposited' && o.due_at && !o.due_notified && new Date(o.due_at) - now <= s.dueSoonHours * 3600000) {
      o.due_notified = true; oc = true; out.dueSoon++;
      notify({ to: o.agent_id, channel: ['app'], type: 'order_due', title: `Đơn ${o.id} sắp đến hạn thanh toán`, body: `${o.customer.name}: còn lại ${(o.amount - o.deposit_amount).toLocaleString('vi-VN')}đ.`, link: '/orders/' + o.id });
    }
  }
  if (oc) store.write('orders', orders);
  const contacts = store.read('contacts'); let cc = false;
  for (const c of contacts) {
    if (!c.agent_id && !c.stale_notified && !c.duplicate_of && daysBetween(c.created_at, now) >= s.contactStaleDays) {
      c.stale_notified = true; cc = true; out.staleContacts++;
      if (c.upline_id) notify({ to: c.upline_id, channel: ['app'], type: 'contact_stale', title: 'Contact chưa đăng ký mã', body: `${c.name} đã ${s.contactStaleDays} ngày chưa đăng ký mã. Hãy liên hệ lại.` });
    }
  }
  // PRD: lead hết hạn sau leadExpiryDays nếu chưa đăng ký mã; cảnh báo trước 7 ngày.
  for (const c of contacts) {
    if (c.agent_id || c.expired || c.duplicate_of) continue;
    const age = daysBetween(c.created_at, now);
    if (age >= s.leadExpiryDays) {
      c.expired = true; c.expired_at = now.toISOString(); cc = true; out.expiredContacts++;
      if (c.upline_id) notify({ to: c.upline_id, channel: ['app'], type: 'contact_expired', title: 'Contact đã hết hạn giữ lead', body: `${c.name} quá ${s.leadExpiryDays} ngày chưa đăng ký mã nên đã trả về kho chung.` });
    } else if (age >= s.leadExpiryDays - 7 && !c.expiry_warned) {
      c.expiry_warned = true; cc = true; out.expiringContacts++;
      if (c.upline_id) notify({ to: c.upline_id, channel: ['app'], type: 'contact_expiring', title: 'Contact sắp hết hạn giữ lead', body: `${c.name} còn ${s.leadExpiryDays - age} ngày. Hãy liên hệ để hoàn tất đăng ký mã.` });
    }
  }
  if (cc) store.write('contacts', contacts);
  return out;
}

/* ---------- Dashboard New Agent + KPI phát triển đối tác ---------- */
function newAgentDashboard(now = new Date()) {
  const orders = store.read('orders'); const agents = withStatus(store.read('agents'), orders, now);
  const contacts = store.read('contacts');
  const firstPaid = {};
  for (const o of orders) if (o.status === 'paid' && (!firstPaid[o.agent_id] || o.paid_at < firstPaid[o.agent_id])) firstPaid[o.agent_id] = o.paid_at;
  const l4At = (a) => (a.level_history.find((h) => h.level === 4) || {}).at || a.registered_at;
  const rows = agents.filter((a) => !a.legacy && a.level >= 4 && daysBetween(l4At(a), now) <= 90).map((a) => ({
    id: a.id, code: a.code, name: a.name, province: a.province, level: a.level, level_name: cfg.LEVELS[a.level], status_layer: a.status_layer,
    support_id: a.support_id, days_since_l4: daysBetween(l4At(a), now), days_to_active: firstPaid[a.id] ? daysBetween(l4At(a), firstPaid[a.id]) : null, link_active: a.link_active,
  })).sort((a, b) => a.days_since_l4 - b.days_since_l4);
  const cohort = rows.filter((r) => r.days_since_l4 >= 30);
  const active30 = cohort.filter((r) => r.days_to_active != null && r.days_to_active <= 30).length;
  const tta = rows.filter((r) => r.days_to_active != null).map((r) => r.days_to_active);
  const l0 = contacts.length, l4 = contacts.filter((c) => c.agent_id).length;
  return {
    kpi: {
      new_agents_90d: rows.length, pct_active_30d: cohort.length ? Math.round((active30 / cohort.length) * 1000) / 10 : null,
      avg_time_to_active_days: tta.length ? Math.round((tta.reduce((a, b) => a + b, 0) / tta.length) * 10) / 10 : null,
      recruit_conversion_l0_l4: l0 ? Math.round((l4 / l0) * 1000) / 10 : null, contacts_total: l0,
    },
    rows,
  };
}

/* ---------- Doanh thu / học viên theo nhóm sản phẩm ---------- */
function revenueByGroup(q = {}) {
  const list = store.read('orders').filter((o) => o.status === 'paid' && (!q.from || o.paid_at.slice(0, 10) >= q.from) && (!q.to || o.paid_at.slice(0, 10) <= q.to));
  const g = {};
  for (const o of list) {
    const k = o.product_group + '|' + (o.product_kind || 'live');
    const r = (g[k] = g[k] || { group: o.product_group, kind: o.product_kind || 'live', orders: 0, students: new Set(), revenue: 0, commission: 0 });
    r.orders++; r.students.add(o.customer.phone || o.customer.email); r.revenue += o.amount; r.commission += o.commission_estimated || 0;
  }
  const rows = Object.values(g).map((r) => ({ ...r, students: r.students.size }));
  return { rows, total: rows.reduce((a, r) => ({ orders: a.orders + r.orders, revenue: a.revenue + r.revenue, commission: a.commission + r.commission }), { orders: 0, revenue: 0, commission: 0 }) };
}

/* ---------- Cập nhật cấp bậc theo batch (CSV: code,level) ---------- */
function batchLevel(csv, actor) {
  const agents = store.read('agents'); const res = { updated: 0, errors: [] };
  String(csv || '').split(/\r?\n/).forEach((line, i) => {
    const [code, lv] = line.split(',').map((x) => (x || '').trim()); if (!code || /^code$/i.test(code)) return;
    const a = agents.find((x) => x.code.toLowerCase() === code.toLowerCase()); const l = +lv;
    if (!a) return res.errors.push({ line: i + 1, error: `Không thấy mã ${code}` });
    if (!Number.isInteger(l) || l < 0 || l > 9) return res.errors.push({ line: i + 1, error: `Level không hợp lệ: ${lv}` });
    if (a.level === l) return;
    a.level = l; a.level_history = [...(a.level_history || []), { level: l, at: new Date().toISOString(), reason: 'Cập nhật batch bởi ' + (actor || 'admin') }]; res.updated++;
  });
  store.write('agents', agents); return res;
}

/* ---------- Order list / filters ---------- */
function listOrders(q = {}, scopeAgentId) {
  let list = store.read('orders');
  if (scopeAgentId) list = list.filter((o) => o.agent_id === scopeAgentId);
  const has = (s, t) => String(s || '').toLowerCase().includes(String(t).toLowerCase());
  if (q.customer) list = list.filter((o) => has(o.customer.name, q.customer) || has(o.customer.phone, q.customer) || has(o.customer.email, q.customer));
  if (q.order_id) list = list.filter((o) => has(o.id, q.order_id));
  if (q.status) list = list.filter((o) => o.status === q.status);
  if (q.voucher) list = list.filter((o) => has(o.voucher, q.voucher));
  if (q.agent_code) list = list.filter((o) => has(o.agent_code, q.agent_code));
  if (q.product_group) list = list.filter((o) => o.product_group === q.product_group);
  if (q.family) list = list.filter((o) => (o.family || catalogSeed.familyOf(o.line_id)) === q.family);
  if (q.from) list = list.filter((o) => o.created_at.slice(0, 10) >= q.from);
  if (q.to) list = list.filter((o) => o.created_at.slice(0, 10) <= q.to);
  list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const total = list.length;
  const page = Math.max(1, +q.page || 1), size = Math.min(200, +q.size || 50);
  const view = (o) => ({ ...o, brand: cfg.PRODUCT_GROUPS[o.product_group] || o.product_group, family: o.family || catalogSeed.familyOf(o.line_id) || o.line_name });
  return { total, page, size, revenue: list.filter((o) => o.status === 'paid').reduce((s, o) => s + o.amount, 0), items: list.slice((page - 1) * size, page * size).map(view) };
}

/* ---------- CSV export ---------- */
function toCSV(rows, cols) {
  const esc = (v) => { v = v ?? ''; v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [cols.map((c) => c[1]).join(','), ...rows.map((r) => cols.map((c) => esc(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(','))].join('\n');
}

/* ---------- Agent portal (dữ liệu của chính đại sứ) ---------- */
const publicAgent = (a) => { if (!a) return a; const { password_hash, ...rest } = a; return { ...rest, has_password: !!password_hash }; };
const vnMonth = (iso) => new Date(+new Date(iso) + 7 * 3600000).toISOString().slice(0, 7);
const money = (n) => Math.round(n || 0);

function monthStats(orders, ym) {
  const paid = orders.filter((o) => o.status === 'paid' && o.paid_at && vnMonth(o.paid_at) === ym);
  return { orders: paid.length, revenue: paid.reduce((s, o) => s + o.amount, 0), commission: paid.reduce((s, o) => s + (o.commission_estimated || 0), 0) };
}
function nextStep(agent, hasPaid) {
  if (agent.level < 7 && !hasPaid) return { title: 'Tạo đơn đầu tiên', body: 'Đơn đầu tiên giúp bạn lên Active (L7) và nhận hoa hồng. Dùng nút + để tạo đơn nhanh, hoặc gửi link giới thiệu cho khách.' };
  if (agent.level === 7) return { title: 'Xây đội nhóm', body: 'Mời một đại sứ mới qua link tuyển dụng. Khi người đó phát sinh doanh số đầu tiên, bạn lên Team Builder (L8).' };
  return null;
}
function agentToday(agentId, now = new Date()) {
  const agents = store.read('agents'); const me = agents.find((a) => a.id === agentId);
  const orders = store.read('orders'); const mine = orders.filter((o) => o.agent_id === agentId);
  const ym = vnMonth(now.toISOString());
  const st = monthStats(mine, ym);
  const lastM = new Date(now); lastM.setUTCMonth(lastM.getUTCMonth() - 1);
  const prev = monthStats(mine, vnMonth(lastM.toISOString()));
  const s = cfg.settings();
  const trend = [];
  for (let i = 5; i >= 0; i--) { const dt = new Date(now); dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() - i); const key = vnMonth(dt.toISOString()); trend.push({ key, ...monthStats(mine, key) }); }
  const goal = money(me.goal_monthly || s.defaultGoalMonthly);
  const pending = mine.filter((o) => o.status === 'deposited');
  const downline = agents.filter((a) => a.upline_id === agentId);
  const dst = withStatus(downline, orders, now);
  const teamRevenue = orders.filter((o) => downline.some((x) => x.id === o.agent_id)).filter((o) => o.status === 'paid' && o.paid_at && vnMonth(o.paid_at) === ym).reduce((a, o) => a + o.amount, 0);
  const contacts = store.read('contacts').filter((c) => c.upline_id === agentId && !c.agent_id && !c.expired);
  const dueList = pending.map((o) => ({ id: o.id, customer: o.customer.name, phone: o.customer.phone, product: o.product_name, remaining: o.amount - o.deposit_amount, due_at: o.due_at, hours_left: o.due_at ? Math.round((new Date(o.due_at) - now) / 3600000) : null })).sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)));
  const leads = contacts.map((c) => { const age = daysBetween(c.created_at, now); return { id: c.id, name: c.name, phone: c.phone, level: c.level, age_days: age, days_left: Math.max(0, s.leadExpiryDays - age), stale: age >= s.contactStaleDays, duplicate: !!c.duplicate_of }; })
    .filter((c) => !c.duplicate).sort((a, b) => a.days_left - b.days_left);
  const notifs = store.read('notifications').filter((n) => n.to === agentId);
  return {
    me: { id: me.id, code: me.code, name: me.name, level: me.level, level_name: cfg.LEVELS[me.level], status_layer: agentStatus(me, lastPaidMap(orders)[me.id], now), affiliate_link: me.affiliate_link, link_active: me.link_active, province: me.province, email: me.email, phone: me.phone, avatar: me.avatar || null, must_change_password: !!me.must_change_password },
    month: { key: ym, ...st, pending_commission: pending.reduce((a, o) => a + (commissionFor(o.amount, o.line_id, o.created_at).amount || 0), 0), pending_orders: pending.length, prev_commission: prev.commission, change_pct: prev.commission ? Math.round(((st.commission - prev.commission) / prev.commission) * 100) : null },
    trend, reports: agentReports(agentId, now),
    goal: { target: goal, achieved: st.commission, pct: goal ? Math.min(100, Math.round((st.commission / goal) * 100)) : 0, remaining: Math.max(0, goal - st.commission) },
    actions: { deposits_due: dueList, leads: leads.slice(0, 8), leads_total: leads.length },
    team: { size: downline.length, active: dst.filter((x) => x.status_layer === 'core' || x.status_layer === 'new').length, at_risk: dst.filter((x) => x.status_layer === 'at_risk').length, month_revenue: teamRevenue },
    notifications: { unread: notifs.filter((n) => !n.read).length, latest: notifs.slice(-5).reverse() },
    next_step: nextStep(me, mine.some((o) => o.status === 'paid')),
  };
}
function agentTeam(agentId, now = new Date()) {
  const agents = store.read('agents'); const orders = store.read('orders'); const ym = vnMonth(now.toISOString());
  const rows = withStatus(agents.filter((a) => a.upline_id === agentId), orders, now).map((a) => {
    const st = monthStats(orders.filter((o) => o.agent_id === a.id), ym);
    return { id: a.id, code: a.code, name: a.name, province: a.province, phone: a.phone, level: a.level, level_name: cfg.LEVELS[a.level], status_layer: a.status_layer, last_paid_at: a.last_paid_at, month_revenue: st.revenue, month_orders: st.orders };
  }).sort((a, b) => b.month_revenue - a.month_revenue);
  const total = rows.reduce((s, r) => s + r.month_revenue, 0);
  const top = rows[0];
  return { size: rows.length, month_revenue: total, concentration: total && top ? Math.round((top.month_revenue / total) * 100) / 100 : 0, concentration_alert: !!(total && top && top.month_revenue / total >= cfg.settings().concentrationAlert && rows.length > 1), rows };
}

/* ---------- P2: nhiều thông báo cùng lúc (một lần ghi file) ---------- */
function notifyMany(items) {
  const list = store.read('notifications'); const now = new Date().toISOString();
  for (const x of items) list.push({ id: store.uid('nt'), to: x.to, channel: x.channel || ['app'], type: x.type, title: x.title, body: x.body, link: x.link || null, created_at: now, read: false, delivered: { app: true, email: (x.channel || []).includes('email') ? 'queued' : undefined } });
  store.write('notifications', list); return items.length;
}

/* ---------- P2: Org chart + cảnh báo tập trung doanh thu (BD concentration) ---------- */
function orgTree(rootId, now = new Date()) {
  const orders = store.read('orders'); const agents = withStatus(store.read('agents'), orders, now);
  const ym = vnMonth(now.toISOString()); const thr = cfg.settings().concentrationAlert;
  const rev = {};
  for (const o of orders) if (o.status === 'paid' && o.paid_at && vnMonth(o.paid_at) === ym) rev[o.agent_id] = (rev[o.agent_id] || 0) + o.amount;
  const ids = new Set(agents.map((a) => a.id)); const kids = {};
  for (const a of agents) (kids[a.upline_id && ids.has(a.upline_id) && a.upline_id !== a.id ? a.upline_id : '_root'] ||= []).push(a);
  const seen = new Set(); const alerts = [];
  const build = (a) => {
    seen.add(a.id);
    const ch = (kids[a.id] || []).filter((c) => !seen.has(c.id)).map(build);
    const own = rev[a.id] || 0;
    const branch = ch.reduce((x, c) => x + c.team_revenue, 0);
    const top = ch.reduce((m, c) => (c.team_revenue > (m ? m.team_revenue : -1) ? c : m), null);
    const share = branch > 0 && top ? top.team_revenue / branch : 0;
    const alert = ch.length >= 2 && share >= thr;
    const node = { id: a.id, code: a.code, name: a.name, province: a.province, level: a.level, level_name: cfg.LEVELS[a.level], status_layer: a.status_layer, own_revenue: own, team_revenue: own + branch, size: ch.reduce((x, c) => x + 1 + c.size, 0),
      concentration: { share: Math.round(share * 100) / 100, top_id: top ? top.id : null, top_name: top ? top.name : null, alert }, children: ch };
    if (alert) alerts.push({ id: a.id, code: a.code, name: a.name, share: node.concentration.share, top_name: top.name, branch_revenue: branch });
    return node;
  };
  let roots;
  if (rootId) { const r = agents.find((a) => a.id === rootId); roots = r ? [build(r)] : []; }
  else roots = (kids._root || []).map(build).filter((n) => n.children.length);
  return { month: ym, roots, alerts: alerts.sort((a, b) => b.share - a.share), total_agents: agents.length, solo: rootId ? 0 : (kids._root || []).filter((a) => !(kids[a.id] || []).length).length };
}

/* ---------- P2: Báo cáo quản lý khách hàng / phễu L0-L7 ---------- */
function funnelReport(q = {}) {
  const inRange = (iso) => (!q.from || iso.slice(0, 10) >= q.from) && (!q.to || iso.slice(0, 10) <= q.to);
  const agents = store.read('agents').filter((a) => !a.legacy); // agent migrate không có lịch sử thật
  const contacts = store.read('contacts').filter((c) => !c.duplicate_of);
  const aById = Object.fromEntries(agents.map((a) => [a.id, a]));
  const maxLvl = (x) => Math.max(x.level, ...((x.level_history || x.history || []).map((h) => h.level)));
  const pop = [];
  for (const c of contacts) {
    if (!inRange(c.created_at)) continue;
    const ag = c.agent_id ? aById[c.agent_id] : null;
    pop.push({ lvl: ag ? maxLvl(ag) : maxLvl(c), source: c.source || 'manual', expired: !!c.expired && !c.agent_id });
  }
  const linked = new Set(contacts.filter((c) => c.agent_id).map((c) => c.agent_id));
  for (const a of agents) if (!linked.has(a.id) && inRange(a.registered_at)) pop.push({ lvl: maxLvl(a), source: 'direct', expired: false }); // đăng ký thẳng: coi như đã qua L0-L3
  const steps = []; let prev = null; const l0 = pop.length;
  for (let n = 0; n <= 7; n++) {
    const reached = pop.filter((x) => x.lvl >= n).length;
    steps.push({ level: n, name: cfg.LEVELS[n], reached, cr_prev: prev == null ? null : prev ? Math.round((reached / prev) * 1000) / 10 : null, cr_l0: l0 ? Math.round((reached / l0) * 1000) / 10 : null });
    prev = reached;
  }
  const bySource = {}; for (const x of pop) { const r = (bySource[x.source] = bySource[x.source] || { source: x.source, total: 0, registered: 0 }); r.total++; if (x.lvl >= 4) r.registered++; }
  return { total: l0, expired: pop.filter((x) => x.expired).length, excluded_legacy: store.read('agents').filter((a) => a.legacy).length, steps, by_source: Object.values(bySource).map((r) => ({ ...r, cr: r.total ? Math.round((r.registered / r.total) * 1000) / 10 : null })) };
}

/* ---------- P2: Leader Board (top 10 doanh thu / học viên, top 3 mỗi nhóm sản phẩm) ---------- */
function leaderboard(q = {}, now = new Date(), meId = null) {
  const ym = q.month || vnMonth(now.toISOString());
  const orders = store.read('orders').filter((o) => o.status === 'paid' && o.paid_at && (q.from || q.to ? (!q.from || o.paid_at.slice(0, 10) >= q.from) && (!q.to || o.paid_at.slice(0, 10) <= q.to) : vnMonth(o.paid_at) === ym));
  const agents = Object.fromEntries(store.read('agents').map((a) => [a.id, a]));
  const per = {}; const grp = {};
  for (const o of orders) {
    const a = agents[o.agent_id]; if (!a) continue;
    const r = (per[a.id] = per[a.id] || { id: a.id, code: a.code, name: a.name, province: a.province, level: a.level, revenue: 0, orders: 0, _st: new Set() });
    r.revenue += o.amount; r.orders++; r._st.add(o.customer.phone || o.customer.email);
    const g = ((grp[o.product_group] = grp[o.product_group] || {})[a.id] = grp[o.product_group][a.id] || { id: a.id, code: a.code, name: a.name, province: a.province, revenue: 0, orders: 0 });
    g.revenue += o.amount; g.orders++;
  }
  const rows = Object.values(per).map(({ _st, ...r }) => ({ ...r, students: _st.size }));
  const rank = (arr, key) => arr.slice().sort((a, b) => b[key] - a[key] || b.revenue - a.revenue).map((r, i) => ({ rank: i + 1, ...r }));
  const byRev = rank(rows, 'revenue'), byStu = rank(rows, 'students');
  const out = {
    period: q.from || q.to ? { from: q.from || null, to: q.to || null } : { month: ym },
    top_revenue: byRev.slice(0, 10), top_students: byStu.slice(0, 10),
    by_group: Object.fromEntries(Object.entries(grp).map(([g, m]) => [g, rank(Object.values(m), 'revenue').slice(0, 3)])), participants: rows.length,
  };
  // Xếp hạng tuyển dụng: số đại sứ mới mở mã trong kỳ mà mình là upline trực tiếp.
  const inPeriod = (iso) => iso && (q.from || q.to ? (!q.from || iso.slice(0, 10) >= q.from) && (!q.to || iso.slice(0, 10) <= q.to) : vnMonth(iso) === ym);
  const rec = {};
  for (const x of Object.values(agents)) {
    if (!x.upline_id || !agents[x.upline_id] || !inPeriod(x.joined_at || x.registered_at)) continue;
    const u = agents[x.upline_id];
    const r = (rec[u.id] = rec[u.id] || { id: u.id, code: u.code, name: u.name, province: u.province, level: u.level, recruits: 0, team_size: Object.values(agents).filter((y) => y.upline_id === u.id).length });
    r.recruits++;
  }
  const byRec = Object.values(rec).sort((a, b) => b.recruits - a.recruits || b.team_size - a.team_size).map((r, i) => ({ rank: i + 1, ...r }));
  out.top_recruit = byRec.slice(0, 10); out.recruit_participants = byRec.length; out.recruits_total = byRec.reduce((a, r) => a + r.recruits, 0);
  if (meId) {
    const a = byRev.find((r) => r.id === meId), b = byStu.find((r) => r.id === meId), c = byRec.find((r) => r.id === meId);
    out.me = { revenue_rank: a ? a.rank : null, students_rank: b ? b.rank : null, revenue: a ? a.revenue : 0, students: b ? b.students : 0, recruit_rank: c ? c.rank : null, recruits: c ? c.recruits : 0, team_size: Object.values(agents).filter((y) => y.upline_id === meId).length };
  }
  return out;
}

/* ---------- P2: Trung tâm thông báo (push theo phân khúc) ---------- */
function segmentAgents(seg = {}, now = new Date()) {
  const orders = store.read('orders'); let list = withStatus(store.read('agents'), orders, now).filter((a) => a.level >= 4);
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  if (arr(seg.status).length) list = list.filter((a) => arr(seg.status).includes(a.status_layer));
  if (arr(seg.model).length) list = list.filter((a) => arr(seg.model).includes(a.model));
  if (seg.level_min !== undefined && seg.level_min !== '') list = list.filter((a) => a.level >= +seg.level_min);
  if (seg.level_max !== undefined && seg.level_max !== '') list = list.filter((a) => a.level <= +seg.level_max);
  if (seg.province) list = list.filter((a) => String(a.province || '').toLowerCase().includes(String(seg.province).toLowerCase()));
  if (seg.upline_code) {
    const all = store.read('agents'); const up = all.find((a) => a.code.toLowerCase() === String(seg.upline_code).trim().toLowerCase());
    const team = new Set(); const walk = (id) => all.filter((a) => a.upline_id === id && !team.has(a.id)).forEach((a) => { team.add(a.id); walk(a.id); });
    if (up) walk(up.id);
    list = list.filter((a) => team.has(a.id));
  }
  return list;
}
function broadcast(input, actor, now = new Date()) {
  const bad = (m) => { const e = new Error(m); e.status = 400; return e; };
  const title = String(input.title || '').trim(), body = String(input.body || '').trim();
  const list = segmentAgents(input.segment || {}, now);
  if (input.dry_run) return { count: list.length, sample: list.slice(0, 5).map((a) => `${a.name} (${a.code})`) };
  if (!title || !body) throw bad('Cần tiêu đề và nội dung');
  if (title.length > 120 || body.length > 2000) throw bad('Nội dung quá dài');
  if (!list.length) throw bad('Phân khúc không có đại sứ nào');
  const channel = input.email ? ['app', 'email'] : ['app'];
  notifyMany(list.map((a) => ({ to: a.id, channel, type: 'broadcast', title, body })));
  const log = store.read('broadcasts'); const rec = { id: store.uid('bc'), title, body, segment: input.segment || {}, channel, count: list.length, actor: actor || null, at: now.toISOString() };
  log.push(rec); store.write('broadcasts', log); return rec;
}

module.exports = { normalizeRegistration, TERMS_VERSION, createProspect, setProspectLevel, agentReports, PROSPECT_SOURCES, notifyMany, orgTree, funnelReport, leaderboard, segmentAgents, broadcast, publicAgent, agentToday, agentTeam, vnMonth, createContact, setContactLevel, runJobs, newAgentDashboard, revenueByGroup, batchLevel, commissionTable, agentStatus, STATUS_LABEL, withStatus, commissionFor, notify, registerAgent, createOrder, completeDeposit, listOrders, toCSV, setLevel, daysBetween };
