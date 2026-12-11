const store = require('./store');
const cfg = require('./config');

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

function registerAgent(input) {
  const need = (k, label) => { if (!String(input[k] || '').trim()) { const e = new Error(`Vui lòng nhập ${label}`); e.status = 400; throw e; } };
  need('name', 'họ và tên'); need('phone', 'số điện thoại'); need('email', 'email'); need('province', 'Tỉnh/Thành');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) { const e = new Error('Email không hợp lệ'); e.status = 400; throw e; }
  const agents = store.read('agents');
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.replace(/\s/g, '');
  if (agents.some((a) => a.email === email || a.phone === phone)) { const e = new Error('Email hoặc SĐT đã được đăng ký'); e.status = 409; throw e; }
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
  };
  setLevel(agent, 4, 'Đăng ký mã thành công');
  agents.push(agent);
  store.write('agents', agents);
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
  const order = {
    id: 'DH' + String(10000 + orders.length + 1), agent_id: agent.id, agent_code: agent.code,
    customer: { name: c.name.trim(), phone: String(c.phone).replace(/\s/g, ''), email: (c.email || '').trim() },
    product_id: product.id, product_name: product.name, product_group: product.group, product_kind: product.kind, line_id: line.id, line_name: line.name,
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
  if (q.from) list = list.filter((o) => o.created_at.slice(0, 10) >= q.from);
  if (q.to) list = list.filter((o) => o.created_at.slice(0, 10) <= q.to);
  list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const total = list.length;
  const page = Math.max(1, +q.page || 1), size = Math.min(200, +q.size || 50);
  return { total, page, size, revenue: list.filter((o) => o.status === 'paid').reduce((s, o) => s + o.amount, 0), items: list.slice((page - 1) * size, page * size) };
}

/* ---------- CSV export ---------- */
function toCSV(rows, cols) {
  const esc = (v) => { v = v ?? ''; v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [cols.map((c) => c[1]).join(','), ...rows.map((r) => cols.map((c) => esc(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(','))].join('\n');
}

module.exports = { commissionTable, agentStatus, STATUS_LABEL, withStatus, commissionFor, notify, registerAgent, createOrder, completeDeposit, listOrders, toCSV, setLevel, daysBetween };
