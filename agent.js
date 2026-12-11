/* Cổng Đại sứ AMS — SPA nhỏ, không phụ thuộc thư viện. Offline-first: cache dữ liệu gần nhất + hàng đợi tạo đơn. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => Math.round(n || 0).toLocaleString('vi-VN') + 'đ';
const ico = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
const fmt = (iso) => iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fday = (iso) => iso ? new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const short = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',').replace(',0', '') + ' tr' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n || 0));
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

const S = { tab: 'today', today: null, stale: false, orders: null, orderFilter: '', team: null, contacts: null, catalog: null, lib: null, notifs: null, qrTab: 'sell', teamTab: 'team' };
const TABS = [['today', 'Hôm nay', 'home'], ['orders', 'Đơn hàng', 'bag'], ['team', 'Đội nhóm', 'users'], ['contacts', 'Contact', 'contact'], ['me', 'Tôi', 'user']];
const LVN = { 0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered', 5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted' };
const STATUS = { new: ['New', 'p-info'], core: ['Core', 'p-ok'], at_risk: ['At-risk', 'p-warn'], inactive: ['Inactive', 'p-bad'], churned: ['Churned', 'p-mut'] };
const ORDER_ST = { paid: ['Đã thanh toán', 'p-ok'], deposited: ['Đã cọc', 'p-warn'], cancelled: ['Đã huỷ', 'p-mut'] };

/* ---------- storage: cache theo đại sứ, xoá khi đăng xuất ---------- */
const P = 'ams_a_';
const cget = (k) => { try { return JSON.parse(localStorage.getItem(P + k)); } catch { return null; } };
const cset = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* quota */ } };
const wipe = () => Object.keys(localStorage).filter((k) => k.startsWith(P)).forEach((k) => localStorage.removeItem(k));
const outbox = () => cget('outbox') || [];

/* ---------- API ---------- */
async function api(path, opt = {}) {
  let r;
  try {
    r = await fetch('/api/agent' + path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt, body: opt.body ? JSON.stringify(opt.body) : undefined });
  } catch (e) { const x = new Error('Không có kết nối mạng'); x.network = true; throw x; }
  if (r.status === 401 && !path.startsWith('/auth/login')) { showLogin(); const x = new Error('Cần đăng nhập'); x.status = 401; throw x; }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const x = new Error(data.error || 'Có lỗi xảy ra'); x.status = r.status; throw x; }
  return data;
}
// Tải có fallback cache khi mất mạng
async function load(key, path) {
  try { const d = await api(path); cset(key, d); if (key === 'today') S.stale = false; return d; }
  catch (e) { if (e.network) { S.stale = true; const c = cget(key); if (c) return c; } throw e; }
}

/* ---------- UI helpers ---------- */
const root = $('#root');
let toastT;
function toast(msg) { let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); } t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2800); }
function sheet(html, { lock = false } = {}) {
  closeSheet();
  const s = document.createElement('div'); s.className = 'scrim'; s.id = 'scrim';
  s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  if (!lock) s.addEventListener('click', (e) => { if (e.target === s) closeSheet(); });
  document.body.appendChild(s); return s.firstElementChild;
}
const closeSheet = () => { const s = $('#scrim'); if (s) s.remove(); };
const pill = (t, c) => `<span class="pill ${c}">${esc(t)}</span>`;
const stPill = (k) => (STATUS[k] ? pill(STATUS[k][0], STATUS[k][1]) : '');
const empty = (t) => `<div class="empty">${esc(t)}</div>`;
// Quy tắc hiển thị của Mark: dòng 1 là Mã Đại sứ, dòng 2 là Cấp bậc; không dùng dấu chấm giữa các từ.
const idLines = (me) => `<span>Mã Đại sứ: ${esc(me.code)}</span><span>Cấp bậc: L${me.level} ${esc(me.level_name || LVN[me.level] || '')}</span>`;
const kpi = (label, value, sub, icon, tone = '') => `<div class="kpi"><div class="l"><i class="${tone}">${ico(icon)}</i>${esc(label)}</div><div class="v">${value}</div><div class="s">${sub || '&nbsp;'}</div></div>`;
const hello = () => { const h = +new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 13); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; };
const firstName = (n) => String(n || '').trim().split(/\s+/).slice(-2).join(' ');

/* ---------- Đăng nhập ---------- */
function showLogin(msg) {
  closeSheet(); S.today = null;
  root.innerHTML = `<div class="login"><section class="hero-side"><div class="brand" style="color:#fff"><div class="logo" style="background:#ffffff26">GE</div>Galaxy Education</div>
      <div><h2>Cổng Đại sứ Giáo dục</h2><p>Theo dõi thu nhập, tạo đơn, quản lý đội nhóm và công cụ bán hàng trong một nơi, trên cả máy tính và điện thoại.</p>
        <ul><li><span>${ico('chart')}</span>Hoa hồng tạm tính cập nhật theo từng đơn</li><li><span>${ico('users')}</span>Đội nhóm và xếp hạng theo tháng</li><li><span>${ico('qr')}</span>Mã QR và link giới thiệu cá nhân</li></ul></div>
      <small style="color:#b8c8f5">Hotline hỗ trợ: 0977 515 855</small></section>
    <section class="form-side"><form id="lf" autocomplete="on"><div class="brand"><div class="logo">GE</div>Cổng Đại sứ</div>
      <div><h1>Đăng nhập</h1><p>Dùng mã đại sứ, email hoặc số điện thoại đã đăng ký.</p></div>
      <div class="fld"><label>Mã đại sứ, email hoặc SĐT</label><input name="login" required autocomplete="username" placeholder="GE-10001" autocapitalize="off"></div>
      <div class="fld"><label>Mật khẩu</label><input name="password" type="password" required autocomplete="current-password"></div>
      <div class="err" id="le">${esc(msg || '')}</div>
      <button class="btn block">Đăng nhập</button>
      <p style="text-align:center;font-size:13px">Chưa có mã? <a href="/register-agent.html">Đăng ký đại sứ</a></p></form></section></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const b = $('#lf .btn'); b.disabled = true; $('#le').textContent = '';
    try { const r = await api('/auth/login', { method: 'POST', body: f }); wipe(); await boot(r.must_change_password); }
    catch (er) { $('#le').textContent = er.message; b.disabled = false; }
  };
}

/* ---------- Khung ứng dụng ---------- */
const TITLES = {
  today: () => ['Tổng quan', `${hello()}, ${firstName(S.today.me.name)}`],
  orders: () => ['Đơn hàng', 'Theo dõi đơn của bạn và hoàn thiện cọc'],
  team: () => S.teamTab === 'rank' ? ['Xếp hạng', 'Bảng xếp hạng đại sứ theo tháng'] : ['Đội nhóm', 'Thành viên trực tiếp và doanh thu của đội'],
  contacts: () => ['Contact tuyển dụng', 'Người bạn đang chăm sóc để mời gia nhập'],
  me: () => ['Hồ sơ và công cụ', 'Mã QR, kịch bản tư vấn và tài nguyên'],
};
function shell() {
  const t = S.today, me = t.me, pend = outbox().length;
  const [title, subt] = TITLES[S.tab]();
  const active = (k) => (k === 'rank' ? S.tab === 'team' && S.teamTab === 'rank' : k === 'team' ? S.tab === 'team' && S.teamTab !== 'rank' : S.tab === k);
  const nav = (k, label, icon, extra = '') => `<button data-act="go" data-k="${k}" class="${active(k) ? 'on' : ''}">${ico(icon)}${label}${extra}</button>`;
  const link = (href, label, icon) => `<a href="${href}">${ico(icon)}${label}</a>`;
  const bell = `<button class="icon-btn" data-act="notifs" aria-label="Thông báo">${ico('bell')}${t.notifications.unread ? `<span class="dot">${t.notifications.unread}</span>` : ''}</button>`;
  root.innerHTML = `<div class="shell">
    <aside class="side"><div class="brand"><div class="logo">GE</div><div>Cổng Đại sứ<small>Galaxy Education</small></div></div>
      <nav><div class="grp">Làm việc</div>${nav('today', 'Tổng quan', 'home')}${nav('orders', 'Đơn hàng', 'bag', t.actions.deposits_due.length ? `<span class="bg">${t.actions.deposits_due.length}</span>` : '')}${nav('team', 'Đội nhóm', 'users')}${nav('rank', 'Xếp hạng', 'trophy')}${nav('contacts', 'Contact tuyển dụng', 'contact')}
        <div class="grp">Tài nguyên</div>${link('/campaigns.html', 'Chiến dịch', 'megaphone')}${link('/resources.html', 'Tài nguyên nội dung', 'book')}<button data-act="rates">${ico('percent')}Bảng hoa hồng</button>${link('/announcements.html', 'Thông báo từ Galaxy', 'bell')}
        <div class="grp">Tài khoản</div>${nav('me', 'Hồ sơ và mã QR', 'user')}</nav>
      <div class="me"><div class="who"><div class="avt">${esc(initials(me.name))}</div><div class="t"><b>${esc(me.name)}</b>${idLines(me)}</div></div><div>${stPill(me.status_layer)}</div><button class="out" data-act="logout">${ico('logout')}Đăng xuất</button></div></aside>
    <div class="main">
      <header class="mhead"><div class="who"><div class="avt">${esc(initials(me.name))}</div><div class="t"><b>${esc(me.name)}</b>${idLines(me)}</div></div>${bell}</header>
      <div class="topbar"><div><h1>${esc(title)}</h1><p>${esc(subt)}</p></div><div class="act"><button class="btn" data-act="newOrder">${ico('plus')}Tạo đơn nhanh</button>${bell}</div></div>
      ${S.stale ? '<div class="banner off">Đang xem dữ liệu đã lưu vì không có mạng</div>' : ''}${pend ? `<div class="banner pend">${pend} đơn đang chờ đồng bộ khi có mạng</div>` : ''}
      <div class="content" id="view"></div></div></div>
    <button class="fab ${S.tab === 'me' ? 'hide' : ''}" data-act="newOrder" aria-label="Tạo đơn nhanh">${ico('plus')}Tạo đơn</button>
    <nav class="tabs"><div class="in">${TABS.map(([k, l, i]) => `<button data-act="go" data-k="${k}" class="${S.tab === k ? 'on' : ''}">${ico(i)}${l}${k === 'orders' && t.actions.deposits_due.length ? `<span class="badge">${t.actions.deposits_due.length}</span>` : ''}</button>`).join('')}</div></nav>`;
  view();
}
const V = { today: vToday, orders: vOrders, team: vTeam, contacts: vContacts, me: vMe };
async function view() {
  const el = $('#view'); if (!el) return;
  try { el.innerHTML = await V[S.tab](); } catch (e) { if (e.status !== 401) el.innerHTML = `<div class="card">${empty(e.message)}</div>`; }
}

/* ---------- Tổng quan ---------- */
function vToday() {
  const t = S.today, m = t.month, g = t.goal, a = t.actions;
  const delta = m.change_pct == null ? '' : `<span class="delta ${m.change_pct >= 0 ? 'up' : 'dn'}">${m.change_pct >= 0 ? '+' : '-'}${Math.abs(m.change_pct)}%</span> so với tháng trước`;
  const due = a.deposits_due.map((o) => `<div class="item" data-act="order" data-id="${esc(o.id)}"><div class="av">${ico('wallet')}</div><div class="mid"><b>${esc(o.customer)}</b><span>${esc(o.product)}</span><span>Còn lại ${vnd(o.remaining)}</span></div><div class="end">${o.hours_left != null && o.hours_left <= 24 ? pill(o.hours_left <= 0 ? 'Quá hạn' : 'Còn ' + o.hours_left + ' giờ', 'p-bad') : pill('Hạn ' + fday(o.due_at), 'p-warn')}</div></div>`).join('');
  const leads = a.leads.map((c) => `<div class="item" data-act="go" data-k="contacts"><div class="av">${esc(initials(c.name))}</div><div class="mid"><b>${esc(c.name)}</b><span>${c.age_days} ngày kể từ khi nhận, giai đoạn L${c.level}</span>${c.stale ? '<span style="color:var(--warn)">Cần liên hệ lại</span>' : ''}</div><div class="end">${pill('Còn ' + c.days_left + ' ngày', c.days_left <= 7 ? 'p-bad' : 'p-info')}</div></div>`).join('');
  const mx = Math.max(1, ...t.trend.map((x) => x.commission));
  const chart = `<div class="chart">${t.trend.map((x, i) => `<div class="c ${i === t.trend.length - 1 ? 'now' : ''}" title="${esc(x.key)}: ${vnd(x.commission)}"><em>${x.commission ? short(x.commission) : ''}</em><div class="b" style="height:${Math.max(3, (x.commission / mx) * 100 * 0.78)}%"></div><span>T${esc(x.key.slice(5))}</span></div>`).join('')}</div>`;
  return `<div class="kpis">
    ${kpi('Hoa hồng tạm tính', vnd(m.commission), delta, 'cash', 'g')}
    ${kpi('Doanh thu tháng này', vnd(m.revenue), `${m.orders} đơn đã thanh toán`, 'chart')}
    ${kpi('Chờ hoàn cọc', vnd(m.pending_commission), `${m.pending_orders} đơn hoa hồng dự kiến`, 'wallet', 'o')}
    ${kpi('Đội nhóm', String(t.team.size), `${t.team.active} đang hoạt động, ${t.team.at_risk} cần hỗ trợ`, 'users', 'v')}</div>
  <div class="cols two-one">
    <div class="col">
      <div class="card" style="order:4"><h3>Hoa hồng 6 tháng gần nhất<small>Tạm tính</small></h3>${chart}</div>
      <div class="card" style="order:3"><h3>Việc cần làm hôm nay</h3>${due || leads ? `<div class="list">${due}${leads}</div>` : empty('Không có việc gấp. Hãy tạo đơn mới hoặc chia sẻ link giới thiệu.')}${a.leads_total > a.leads.length ? `<div class="empty">Còn ${a.leads_total - a.leads.length} contact khác</div>` : ''}</div>
    </div>
    <div class="col">
      <div class="card" style="order:1"><h3>Mục tiêu hoa hồng tháng <button class="btn sm ghost" data-act="goal">Đổi mục tiêu</button></h3>
        <div class="goal-n"><b>${g.pct}%</b><span>${vnd(g.achieved)} trên ${vnd(g.target)}</span></div><div class="bar ${g.pct >= 100 ? 'ok' : ''}"><i style="width:${g.pct}%"></i></div>
        <div class="sub"><span>${g.remaining ? 'Còn thiếu' : 'Trạng thái'}</span><b>${g.remaining ? vnd(g.remaining) : 'Đã đạt mục tiêu'}</b></div></div>
      ${t.next_step ? `<div class="card next" style="order:2"><b>${esc(t.next_step.title)}</b><div style="font-size:13px;margin-top:4px;color:var(--ink2)">${esc(t.next_step.body)}</div></div>` : ''}
      <div class="card" style="order:5"><h3>Doanh thu đội tháng này <button class="btn sm ghost" data-act="go" data-k="team">Xem đội</button></h3><div class="goal-n" style="margin:0"><b>${vnd(t.team.month_revenue)}</b></div></div>
    </div></div>`;
}

/* ---------- Đơn hàng ---------- */
async function vOrders() {
  S.orders = await load('orders_' + S.orderFilter, '/orders?size=100' + (S.orderFilter ? '&status=' + S.orderFilter : ''));
  const o = S.orders, q = outbox();
  const chips = [['', 'Tất cả'], ['paid', 'Đã thanh toán'], ['deposited', 'Đã cọc'], ['cancelled', 'Đã huỷ']].map(([k, l]) => `<button class="${S.orderFilter === k ? 'on' : ''}" data-act="ofilter" data-k="${k}">${l}</button>`).join('');
  const st = (x) => pill(...(ORDER_ST[x.status] || [x.status, 'p-mut']));
  const rowsD = q.map((x) => `<tr><td>Chờ gửi</td><td class="nm"><b>${esc(x.body.customer.name)}</b><span>${esc(x.body.customer.phone)}</span></td><td>${esc(x.body.line_id)}</td><td class="r">${vnd(x.body.amount)}</td><td class="r">N/A</td><td>${pill('Chờ đồng bộ', 'p-warn')}</td><td>${fday(new Date(x.at).toISOString())}</td></tr>`).join('')
    + o.items.map((x) => `<tr class="click" data-act="order" data-id="${esc(x.id)}"><td><b>${esc(x.id)}</b></td><td class="nm"><b>${esc(x.customer.name)}</b><span>${esc(x.customer.phone)}</span></td><td>${esc(x.product_name)}</td><td class="r">${vnd(x.amount)}</td><td class="r">${vnd(x.commission_estimated)}</td><td>${st(x)}</td><td>${fday(x.created_at)}</td></tr>`).join('');
  const rowsM = q.map((x) => `<div class="item plain"><div class="av">${ico('wallet')}</div><div class="mid"><b>${esc(x.body.customer.name)}</b><span>Chờ đồng bộ khi có mạng</span></div><div class="end">${vnd(x.body.amount)}</div></div>`).join('')
    + o.items.map((x) => `<div class="item" data-act="order" data-id="${esc(x.id)}"><div class="av">${esc(initials(x.customer.name))}</div><div class="mid"><b>${esc(x.customer.name)}</b><span>${esc(x.product_name)}</span><span>${fday(x.created_at)}</span></div><div class="end">${vnd(x.amount)}<br>${st(x)}</div></div>`).join('');
  const has = q.length || o.items.length;
  return `<div class="toolbar"><div class="chips">${chips}</div><div class="kv only-d" style="text-align:right"><span>Tổng doanh thu đã thanh toán</span><b>${vnd(o.revenue)}</b></div></div>
    <div class="card flush">${has ? `<table class="tbl only-d"><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th class="r">Giá trị</th><th class="r">Hoa hồng</th><th>Trạng thái</th><th>Ngày tạo</th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có đơn hàng. Nhấn Tạo đơn để ghi nhận đơn đầu tiên.')}</div>`;
}
function orderSheet(id) {
  const o = (S.orders && S.orders.items.find((x) => x.id === id)); if (!o) return toast('Mở tab Đơn hàng để xem chi tiết');
  const rest = o.amount - o.deposit_amount;
  return sheet(`<h2>Đơn ${esc(o.id)}<button class="x" data-act="close" aria-label="Đóng">${ico('plus').replace('<svg class="i"', '<svg class="i" style="transform:rotate(45deg)"')}</button></h2>
    <div style="display:flex;gap:8px;align-items:center">${pill(...(ORDER_ST[o.status] || [o.status, 'p-mut']))}<span style="color:var(--mut);font-size:13px">Tạo lúc ${fmt(o.created_at)}</span></div>
    <div class="card" style="background:#fafbfd;box-shadow:none"><div class="list">
      <div class="item plain"><div class="mid kv"><span>Khách hàng</span><b>${esc(o.customer.name)}</b></div><a class="btn sm ghost" href="tel:${esc(o.customer.phone)}">${ico('phone')}${esc(o.customer.phone)}</a></div>
      <div class="item plain"><div class="mid kv"><span>Sản phẩm</span><b>${esc(o.product_name)}</b></div></div>
      <div class="item plain"><div class="mid kv"><span>Giá trị đơn</span><b>${vnd(o.amount)}</b></div></div>
      ${o.order_type === 'deposit' ? `<div class="item plain"><div class="mid kv"><span>Đã cọc</span><b>${vnd(o.deposit_amount)}</b></div><div class="end kv"><span>Còn lại</span><b>${vnd(rest)}</b></div></div>${o.due_at && o.status === 'deposited' ? `<div class="item plain"><div class="mid kv"><span>Hạn hoàn thiện</span><b>${fday(o.due_at)}</b></div></div>` : ''}` : ''}
      <div class="item plain"><div class="mid kv"><span>Hoa hồng tạm tính${o.commission_rate != null ? ', tỉ lệ ' + o.commission_rate + '%' : ''}</span><b>${vnd(o.commission_estimated)}</b></div></div></div></div>
    ${o.status === 'deposited' ? `<button class="btn block" data-act="completeDeposit" data-id="${esc(o.id)}">Hoàn thiện cọc ${vnd(rest)}</button>` : ''}`);
}

/* ---------- Tạo đơn nhanh ---------- */
async function newOrder() {
  if (!S.catalog) { try { S.catalog = await load('catalog', '/catalog'); } catch (e) { return toast(e.message); } }
  const groups = {}; S.catalog.lines.forEach((l) => (groups[l.group] = groups[l.group] || []).push(l));
  const opts = Object.entries(groups).map(([g, ls]) => `<optgroup label="${esc(S.catalog.groups[g] || g)}">${ls.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</optgroup>`).join('');
  sheet(`<h2>Tạo đơn nhanh<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <form id="of" style="display:grid;gap:14px">
      <div class="two"><div class="fld"><label>Sản phẩm</label><select name="line" id="o-line">${opts}</select></div>
      <div class="fld" id="o-vwrap"><label>Gói hoặc biến thể</label><select name="variant" id="o-var"></select></div></div>
      <div class="fld"><label>Giá trị đơn (VND)</label><input name="amount" id="o-amt" inputmode="numeric" required placeholder="0"></div>
      <div class="seg full" id="o-type"><button type="button" class="on" data-v="full">Thanh toán đủ</button><button type="button" data-v="deposit">Đặt cọc</button></div>
      <div class="fld hide" id="o-dwrap"><label>Tiền cọc (VND)</label><input name="deposit" id="o-dep" inputmode="numeric" placeholder="0"></div>
      <div class="two"><div class="fld"><label>Tên khách *</label><input name="cname" required autocomplete="off"></div><div class="fld"><label>SĐT khách *</label><input name="cphone" type="tel" required autocomplete="off"></div></div>
      <div class="two"><div class="fld"><label>Email (không bắt buộc)</label><input name="cemail" type="email"></div><div class="fld"><label>Voucher</label><input name="voucher"></div></div>
      <div class="est" id="o-est"></div><div class="err" id="o-err"></div>
      <button class="btn block" id="o-go">Tạo đơn</button>
      <p style="margin:0;font-size:12px;color:var(--mut);text-align:center">Chế độ giả lập: đơn được ghi nhận ngay, chưa đối soát với CRM. Khi mất mạng, đơn được lưu trên máy và tự gửi lại.</p></form>`);
  let type = 'full';
  const line = () => S.catalog.lines.find((l) => l.id === $('#o-line').value);
  const fill = () => { const l = line(); $('#o-vwrap').classList.toggle('hide', !l.variants.length); $('#o-var').innerHTML = l.variants.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} ${vnd(x.price)}</option>`).join(''); price(); };
  const price = () => { const l = line(); const v = l.variants.find((x) => x.id === $('#o-var').value); $('#o-amt').value = v ? v.price : ''; est(); };
  const est = () => {
    const l = line(); const amt = +String($('#o-amt').value).replace(/\D/g, '') || 0; const box = $('#o-est');
    box.textContent = l.rate == null ? 'Dòng sản phẩm này chưa có hệ số hoa hồng (N/A).' : `Hoa hồng tạm tính: ${vnd((amt * l.rate) / 100)} (tỉ lệ ${l.rate}%)`;
    box.style.background = l.rate == null ? 'var(--warn5)' : ''; box.style.color = l.rate == null ? 'var(--warn)' : '';
  };
  $('#o-line').onchange = fill; $('#o-var').onchange = price; $('#o-amt').oninput = est;
  $('#o-type').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.v; [...$('#o-type').children].forEach((x) => x.classList.toggle('on', x === b)); $('#o-dwrap').classList.toggle('hide', type !== 'deposit'); };
  fill();
  $('#of').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const l = line();
    const num = (v) => +String(v || '').replace(/\D/g, '');
    const body = { client_ref: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)), line_id: l.id, amount: num(f.amount), type, customer: { name: f.cname, phone: f.cphone, email: f.cemail }, voucher: f.voucher };
    if (f.variant && l.variants.length) body.product_id = f.variant;
    if (type === 'deposit') body.deposit_amount = num(f.deposit);
    $('#o-go').disabled = true; $('#o-err').textContent = '';
    try { const o = await api('/orders', { method: 'POST', body }); closeSheet(); toast('Đã tạo đơn ' + o.id); S.orders = null; await refresh(); }
    catch (er) {
      if (er.network) { cset('outbox', [...outbox(), { body, at: Date.now() }]); closeSheet(); toast('Mất mạng, đã lưu đơn và sẽ tự gửi khi có mạng'); shell(); }
      else if (er.status !== 401) { $('#o-err').textContent = er.message; $('#o-go').disabled = false; }
    }
  };
}
async function flush() {
  let q = outbox(); if (!q.length || !navigator.onLine) return;
  let sent = 0;
  for (const x of [...q]) {
    try { await api('/orders', { method: 'POST', body: x.body }); sent++; }
    catch (e) { if (e.network || e.status === 401) break; toast('Đơn offline bị từ chối: ' + e.message); }
    q = q.filter((y) => y.body.client_ref !== x.body.client_ref); cset('outbox', q);
  }
  if (sent) { toast(`Đã đồng bộ ${sent} đơn`); await refresh(); }
}

/* ---------- Đội nhóm và xếp hạng ---------- */
async function vTeam() {
  const seg = `<div class="toolbar"><div class="seg"><button class="${S.teamTab === 'team' ? 'on' : ''}" data-act="teamtab" data-k="team">Đội của tôi</button><button class="${S.teamTab === 'rank' ? 'on' : ''}" data-act="teamtab" data-k="rank">Xếp hạng</button></div>${S.teamTab === 'team' ? `<button class="btn" data-act="invite">${ico('share')}Mời đại sứ mới</button>` : ''}</div>`;
  return seg + (S.teamTab === 'rank' ? await vRank() : await vMyTeam());
}
const treeRows = (nodes, depth = 0) => nodes.map((n) => `<div class="item plain" style="padding-left:${depth * 20}px"><div class="av">${esc(initials(n.name))}</div><div class="mid"><b>${esc(n.name)}</b><span>Mã Đại sứ: ${esc(n.code)}</span>${n.size ? `<span>${n.size} thành viên bên dưới</span>` : ''}</div><div class="end">${vnd(n.team_revenue)}</div></div>` + treeRows(n.children, depth + 1)).join('');
async function vMyTeam() {
  S.team = await load('team', '/team'); const t = S.team;
  let net = null; try { net = await load('network', '/network'); } catch { /* offline */ }
  const active = t.rows.filter((r) => r.status_layer === 'core' || r.status_layer === 'new').length, risk = t.rows.filter((r) => r.status_layer === 'at_risk').length;
  const rowsD = t.rows.map((r) => `<tr><td class="nm"><b>${esc(r.name)}</b><span>Mã Đại sứ: ${esc(r.code)}</span></td><td>L${r.level} ${esc(r.level_name)}</td><td>${esc(r.province || '')}</td><td>${stPill(r.status_layer)}</td><td class="r">${vnd(r.month_revenue)}</td><td class="r">${r.month_orders}</td></tr>`).join('');
  const rowsM = t.rows.map((r) => `<div class="item plain"><div class="av">${esc(initials(r.name))}</div><div class="mid"><b>${esc(r.name)}</b><span>Mã Đại sứ: ${esc(r.code)}</span><span>Cấp bậc: L${r.level} ${esc(r.level_name)}</span></div><div class="end">${vnd(r.month_revenue)}<br>${stPill(r.status_layer)}</div></div>`).join('');
  return `<div class="kpis">${kpi('Doanh thu đội tháng này', vnd(t.month_revenue), 'Thành viên trực tiếp', 'chart')}${kpi('Thành viên trực tiếp', String(t.size), 'Cấp N-1', 'users', 'v')}${kpi('Đang hoạt động', String(active), 'Trạng thái New hoặc Core', 'check', 'g')}${kpi('Cần hỗ trợ', String(risk), 'Trạng thái At-risk', 'bell', 'o')}</div>
    ${t.concentration_alert ? `<div class="alert">Một thành viên đang chiếm ${Math.round(t.concentration * 100)}% doanh thu của đội. Hãy hỗ trợ thêm các thành viên khác để đội vững hơn.</div>` : ''}
    <div class="card flush"><div class="head"><h3>Thành viên trực tiếp</h3></div>${t.rows.length ? `<table class="tbl only-d"><thead><tr><th>Thành viên</th><th>Cấp bậc</th><th>Tỉnh/Thành</th><th>Trạng thái</th><th class="r">Doanh thu tháng</th><th class="r">Số đơn</th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có thành viên. Chia sẻ link tuyển dụng để xây đội nhóm.')}</div>
    ${net && net.size > t.size ? `<div class="card"><h3>Cây đội nhóm<small>${net.size} thành viên</small></h3><div class="list">${treeRows(net.children)}</div></div>` : ''}`;
}
async function vRank() {
  const d = await load('rank', '/leaderboard'); const me = S.today.me; const m = d.me || {};
  const label = (g) => ({ funix: 'FUNiX', hocmai: 'HOCMAI', icanconnect: 'ICANCONNECT' }[g] || g);
  const list = (arr, mode) => arr.map((r) => `<div class="item plain" style="${r.id === me.id ? 'background:var(--pri5);border-radius:10px;padding-left:10px;padding-right:10px' : ''}"><div class="av" style="${r.rank <= 3 ? 'background:#fef3c7;color:#92400e' : ''}">${r.rank}</div><div class="mid"><b>${esc(r.name)}${r.id === me.id ? ' (bạn)' : ''}</b><span>${esc(r.province || '')}</span></div><div class="end">${mode === 'stu' ? r.students + ' học viên' : vnd(r.revenue)}</div></div>`).join('');
  const per = d.period.month ? `tháng ${d.period.month.slice(5)}/${d.period.month.slice(0, 4)}` : 'kỳ đã chọn';
  const grp = Object.entries(d.by_group).map(([g, l]) => `<div class="card"><h3>${esc(label(g))}<small>Top 3 doanh thu</small></h3><div class="list">${list(l)}</div></div>`).join('');
  return `<div class="kpis">${kpi('Thứ hạng doanh thu', m.revenue_rank ? '#' + m.revenue_rank : 'Chưa có', 'Trong ' + per, 'trophy', 'o')}${kpi('Doanh thu của bạn', vnd(m.revenue), per, 'chart')}${kpi('Học viên của bạn', String(m.students || 0), m.students_rank ? 'Hạng ' + m.students_rank : 'Chưa xếp hạng', 'users', 'v')}${kpi('Đại sứ có doanh số', String(d.participants), per, 'check', 'g')}</div>
    <div class="cols one-one"><div class="card"><h3>Top 10 doanh thu</h3>${d.top_revenue.length ? `<div class="list">${list(d.top_revenue)}</div>` : empty('Chưa có đơn thanh toán trong kỳ')}</div>
    <div class="card"><h3>Top 10 số học viên</h3>${d.top_students.length ? `<div class="list">${list(d.top_students, 'stu')}</div>` : empty('Chưa có dữ liệu')}</div></div>
    ${grp ? `<div class="cols one-one">${grp}</div>` : ''}`;
}

/* ---------- Contact tuyển dụng ---------- */
async function vContacts() {
  S.contacts = await load('contacts', '/contacts'); const c = S.contacts;
  const lv = (x) => [0, 1, 2, 3].map((n) => `<option value="${n}" ${x.level === n ? 'selected' : ''}>L${n} ${LVN[n]}</option>`).join('');
  const sel = (x) => x.registered ? pill('Đã đăng ký mã', 'p-ok') : `<select data-act-change="clevel" data-id="${esc(x.id)}">${lv(x)}</select>`;
  const left = (x) => x.registered ? '' : pill('Còn ' + x.days_left + ' ngày', x.days_left <= 7 ? 'p-bad' : 'p-info');
  const rowsD = c.items.map((x) => `<tr><td class="nm"><b>${esc(x.name)}</b><span>${esc(x.email || '')}</span></td><td>${esc(x.phone || '')}</td><td>${sel(x)}</td><td>${left(x)} ${x.duplicate ? pill('Trùng', 'p-warn') : ''}</td><td>${fday(x.created_at)}</td><td class="r">${x.phone ? `<a class="btn sm line" href="tel:${esc(x.phone)}">${ico('phone')}Gọi</a>` : ''}</td></tr>`).join('');
  const rowsM = c.items.map((x) => `<div class="item plain"><div class="av">${esc(initials(x.name))}</div><div class="mid"><b>${esc(x.name)}</b><span>${x.registered ? 'Đã đăng ký mã' : x.age_days + ' ngày kể từ khi nhận'}</span>${x.registered ? '' : `<span style="margin-top:6px"><select data-act-change="clevel" data-id="${esc(x.id)}" style="padding:5px 8px;border-radius:8px;border:1px solid var(--line)">${lv(x)}</select></span>`}</div><div class="end">${left(x)}</div>${x.phone ? `<a class="icon-btn" href="tel:${esc(x.phone)}" aria-label="Gọi">${ico('phone')}</a>` : ''}</div>`).join('');
  return `<div class="toolbar"><div class="kv"><span>Tổng số contact</span><b>${c.total}</b></div><button class="btn" data-act="addContact">${ico('plus')}Thêm contact</button></div>
    <div class="card flush">${c.items.length ? `<table class="tbl only-d"><thead><tr><th>Họ tên</th><th>Số điện thoại</th><th>Giai đoạn</th><th>Thời hạn giữ lead</th><th>Ngày nhận</th><th></th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có contact. Người điền landing page qua link của bạn sẽ hiện ở đây.')}</div>`;
}
function addContact() {
  sheet(`<h2>Thêm contact<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><form id="cf" style="display:grid;gap:14px">
    <div class="fld"><label>Họ tên *</label><input name="name" required></div><div class="two"><div class="fld"><label>Số điện thoại</label><input name="phone" type="tel"></div><div class="fld"><label>Email</label><input name="email" type="email"></div></div>
    <div class="err" id="ce"></div><button class="btn block">Lưu contact</button></form>`);
  $('#cf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/contacts', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast(r.duplicate ? 'Đã lưu, contact này bị trùng' : 'Đã thêm contact'); S.contacts = null; refresh(); } catch (er) { $('#ce').textContent = er.message; } };
}

/* ---------- Hồ sơ và công cụ ---------- */
async function vMe() {
  const me = S.today.me;
  if (!S.lib) { try { S.lib = await load('library', '/library'); } catch { S.lib = { scripts: [], slides: [] }; } }
  const link = S.qrTab === 'sell' ? me.affiliate_link : me.recruit_link;
  const scripts = (S.lib.scripts || []).map((s) => `<div class="script"><b>${esc(s.title)}</b><p>${esc(s.body)}</p><button class="btn sm ghost" data-act="copyText" data-text="${esc(s.body)}">${ico('copy')}Sao chép</button></div>`).join('');
  const li = (href, t, sub, icon) => `<a class="item" href="${href}"><div class="av">${ico(icon)}</div><div class="mid"><b>${t}</b><span>${sub}</span></div></a>`;
  return `<div class="cols one-one"><div class="col">
      <div class="card"><div class="who" style="margin-bottom:14px"><div class="avt" style="width:52px;height:52px;font-size:17px">${esc(initials(me.name))}</div><div class="t"><b style="font-size:17px">${esc(me.name)}</b>${idLines(me)}</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${stPill(me.status_layer)}${pill(me.province || 'Chưa có tỉnh thành', 'p-mut')}</div></div>
      <div class="card"><h3>Mã QR và link của tôi</h3><div class="seg full"><button class="${S.qrTab === 'sell' ? 'on' : ''}" data-act="qrtab" data-k="sell">Bán hàng</button><button class="${S.qrTab === 'recruit' ? 'on' : ''}" data-act="qrtab" data-k="recruit">Tuyển dụng</button></div>
        <div class="qr"><img alt="Mã QR" src="/api/agent/qr.svg?t=${S.qrTab === 'sell' ? 'sell' : 'recruit'}&v=${esc(me.code)}"><div class="linkbox"><input readonly value="${esc(link)}" onclick="this.select()"></div>
        <div class="two" style="width:100%"><button class="btn ghost" data-act="copyText" data-text="${esc(link)}">${ico('copy')}Sao chép</button><button class="btn" data-act="share" data-text="${esc(link)}">${ico('share')}Chia sẻ</button></div></div></div>
      <div class="card"><div class="list"><div class="item" data-act="goal"><div class="av">${ico('chart')}</div><div class="mid"><b>Mục tiêu hoa hồng tháng</b><span>${vnd(S.today.goal.target)}</span></div></div><div class="item" data-act="pw"><div class="av">${ico('user')}</div><div class="mid"><b>Đổi mật khẩu</b></div></div><div class="item" data-act="logout"><div class="av" style="background:var(--bad5);color:var(--bad)">${ico('logout')}</div><div class="mid"><b style="color:var(--bad)">Đăng xuất</b></div></div></div></div></div>
    <div class="col"><div class="card"><h3>Chiến dịch và tài nguyên</h3><div class="list">${li('/campaigns.html', 'Chiến dịch', 'Sản phẩm, chính sách, tài liệu từng chiến dịch', 'megaphone')}<div class="item" data-act="rates"><div class="av">${ico('percent')}</div><div class="mid"><b>Bảng hoa hồng theo sản phẩm</b><span>Tỉ lệ hoa hồng từng dòng sản phẩm</span></div></div>${li('/resources.html', 'Tài nguyên nội dung', 'Hình ảnh, bài viết, tài liệu bán hàng', 'book')}${li('/announcements.html', 'Thông báo từ Galaxy Education', 'Tin mới và thay đổi chính sách', 'bell')}</div></div>
      <div class="card"><h3>Kịch bản tư vấn</h3>${scripts || empty('Chưa có kịch bản')}</div></div></div>`;
}

/* ---------- Cửa sổ nhỏ ---------- */
function goalSheet() {
  sheet(`<h2>Mục tiêu hoa hồng tháng<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><form id="gf" style="display:grid;gap:14px"><div class="fld"><label>Mục tiêu (VND)</label><input name="t" inputmode="numeric" value="${S.today.goal.target}" required></div><div class="err" id="ge"></div><button class="btn block">Lưu mục tiêu</button></form>`);
  $('#gf').onsubmit = async (e) => { e.preventDefault(); try { await api('/goal', { method: 'PUT', body: { target: +String(new FormData(e.target).get('t')).replace(/\D/g, '') } }); closeSheet(); await refresh(); } catch (er) { $('#ge').textContent = er.message; } };
}
function pwSheet(force) {
  sheet(`<h2>${force ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu'}${force ? '' : '<button class="x" data-act="close" aria-label="Đóng">✕</button>'}</h2>${force ? '<p style="margin:0;font-size:13px;color:var(--mut)">Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu riêng để tiếp tục.</p>' : ''}
    <form id="pf" style="display:grid;gap:14px"><div class="fld"><label>Mật khẩu hiện tại</label><input name="current" type="password" required autocomplete="current-password"></div><div class="fld"><label>Mật khẩu mới (tối thiểu 8 ký tự)</label><input name="next" type="password" minlength="8" required autocomplete="new-password"></div><div class="err" id="pe"></div><button class="btn block">Lưu mật khẩu</button></form>`, { lock: !!force });
  $('#pf').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/change-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast('Đã đổi mật khẩu'); S.today.me.must_change_password = false; } catch (er) { $('#pe').textContent = er.message; } };
}
async function notifSheet() {
  let list; try { list = await load('notifs', '/notifications'); } catch (e) { return toast(e.message); }
  sheet(`<h2>Thông báo<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>${list.length ? list.map((n) => `<div class="nt ${n.read ? '' : 'unread'}"><b>${esc(n.title)}</b>${esc(n.body)}<span>${fmt(n.created_at)}</span></div>`).join('') : empty('Chưa có thông báo')}`);
  if (list.some((n) => !n.read)) { try { await api('/notifications/read', { method: 'POST', body: {} }); S.today.notifications.unread = 0; shell(); } catch { /* offline */ } }
}
async function rates() {
  try { S.catalog = S.catalog || await load('catalog', '/catalog'); } catch (e) { return toast(e.message); }
  const groups = {}; S.catalog.lines.forEach((l) => (groups[l.group] = groups[l.group] || []).push(l));
  const names = { funix: 'FUNiX', hocmai: 'HOCMAI', icanconnect: 'ICANCONNECT' };
  sheet(`<h2>Bảng hoa hồng${S.catalog.period ? ', kỳ ' + esc(S.catalog.period) : ''}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <p style="margin:0;font-size:13px;color:var(--mut)">Hoa hồng bằng giá trị đơn nhân với tỉ lệ của dòng sản phẩm. Số liệu tạm tính, đối soát vào cuối kỳ.</p>
    ${Object.entries(groups).map(([g, ls]) => `<div class="card" style="background:#fafbfd;box-shadow:none"><h3>${esc(names[g] || g)}</h3><div class="list">${ls.map((l) => `<div class="item plain"><div class="mid"><b>${esc(l.name)}</b></div><div class="end">${l.rate == null ? pill('N/A', 'p-mut') : pill(l.rate + '%', 'p-ok')}</div></div>`).join('')}</div></div>`).join('')}`);
}
async function share(text) {
  try { if (navigator.share) return await navigator.share({ title: 'Galaxy Education', text: 'Đăng ký hoặc tìm hiểu cùng Galaxy Education', url: text }); } catch { return; }
  copy(text);
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Đã sao chép'); } catch { toast('Không sao chép được, hãy giữ để chọn'); } }

/* ---------- Hành động ---------- */
async function refresh() { S.stale = false; try { S.today = await load('today', '/today'); } catch (e) { if (e.status === 401) return; } shell(); }
function go(k) {
  if (k === 'rank') { S.tab = 'team'; S.teamTab = 'rank'; } else if (k === 'team') { S.tab = 'team'; S.teamTab = 'team'; } else S.tab = k;
  history.replaceState(null, '', '#' + (k === 'rank' ? 'rank' : S.tab)); shell(); window.scrollTo(0, 0);
}
const acts = {
  go: (el) => go(el.dataset.k),
  ofilter: (el) => { S.orderFilter = el.dataset.k; view(); },
  order: async (el) => { if (!S.orders) { try { S.orders = await load('orders_', '/orders?size=100'); } catch (e) { return toast(e.message); } } orderSheet(el.dataset.id); },
  rates, newOrder, addContact, goal: goalSheet, pw: () => pwSheet(false), notifs: notifSheet, close: closeSheet,
  teamtab: (el) => { S.teamTab = el.dataset.k; shell(); },
  qrtab: (el) => { S.qrTab = el.dataset.k; view(); },
  copyText: (el) => copy(el.dataset.text), share: (el) => share(el.dataset.text),
  invite: () => share(S.today.me.recruit_link),
  logout: async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } wipe(); S.catalog = S.lib = S.orders = S.team = S.contacts = null; showLogin(); },
  completeDeposit: async (el) => {
    if (!confirm('Xác nhận khách đã thanh toán phần còn lại?')) return; el.disabled = true;
    try { await api(`/orders/${el.dataset.id}/complete-deposit`, { method: 'POST', body: {} }); closeSheet(); toast('Đã hoàn thiện cọc'); S.orders = null; await refresh(); } catch (e) { toast(e.message); el.disabled = false; }
  },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && acts[el.dataset.act]) { if (el.tagName === 'A') return; e.preventDefault(); acts[el.dataset.act](el); } });
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-act-change="clevel"]'); if (!el) return;
  try { await api('/contacts/' + el.dataset.id, { method: 'PATCH', body: { level: +el.value } }); toast('Đã cập nhật'); } catch (er) { toast(er.message); }
});

/* ---------- Khởi động ---------- */
async function boot(forcePw) {
  const h = location.hash.slice(1);
  if (h === 'rank') { S.tab = 'team'; S.teamTab = 'rank'; } else if (V[h]) S.tab = h;
  try { S.today = await load('today', '/today'); } catch (e) { if (e.status === 401) return showLogin(); if (!cget('today')) return showLogin('Không kết nối được máy chủ'); }
  shell(); if (forcePw || S.today.me.must_change_password) pwSheet(true); else if (h === 'rates') rates();
  flush();
}
window.addEventListener('online', async () => { await flush(); refresh(); });
window.addEventListener('offline', () => { S.stale = true; if (S.today) shell(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
})();
