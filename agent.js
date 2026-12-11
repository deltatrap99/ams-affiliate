/* Cổng Đại sứ AMS — SPA nhỏ, không phụ thuộc thư viện. Offline-first: cache dữ liệu gần nhất + hàng đợi tạo đơn. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => Math.round(n || 0).toLocaleString('vi-VN') + 'đ';
const ico = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
const fmt = (iso) => iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

const S = { tab: 'today', today: null, stale: false, orders: null, orderFilter: '', team: null, contacts: null, catalog: null, lib: null, notifs: null, qrTab: 'sell', teamTab: 'team', busy: false };
const TABS = [['today', 'Hôm nay', 'home'], ['orders', 'Đơn hàng', 'bag'], ['team', 'Đội nhóm', 'users'], ['contacts', 'Contact', 'contact'], ['me', 'Tôi', 'user']];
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
const empty = (t) => `<div class="empty">${esc(t)}</div>`;

/* ---------- Login ---------- */
function showLogin(msg) {
  closeSheet(); S.today = null;
  root.innerHTML = `<div class="login"><form id="lf" autocomplete="on">
    <div class="logo">GE</div><div><h1>Cổng Đại sứ</h1><p>Đăng nhập để xem thu nhập, đơn hàng và đội nhóm của bạn.</p></div>
    <div class="fld"><label>Mã đại sứ, email hoặc SĐT</label><input name="login" required autocomplete="username" placeholder="GE-10001" autocapitalize="off"></div>
    <div class="fld"><label>Mật khẩu</label><input name="password" type="password" required autocomplete="current-password"></div>
    <div class="err" id="le">${esc(msg || '')}</div>
    <button class="btn block">Đăng nhập</button>
    <p style="text-align:center">Chưa có mã? <a href="/register-agent.html">Đăng ký đại sứ</a></p></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const b = $('#lf .btn'); b.disabled = true; $('#le').textContent = '';
    try { const r = await api('/auth/login', { method: 'POST', body: f }); wipe(); await boot(r.must_change_password); }
    catch (er) { $('#le').textContent = er.message; b.disabled = false; }
  };
}

/* ---------- Shell ---------- */
function shell() {
  const t = S.today, me = t.me;
  const pend = outbox().length;
  root.innerHTML = `<div class="app">
    <header class="top"><div class="hi"><b>Xin chào, ${esc(me.name.split(' ').slice(-1)[0])} 👋</b><span>${esc(me.code)} · L${me.level} ${esc(me.level_name)}</span></div>
      <button class="icon-btn" data-act="notifs" aria-label="Thông báo">${ico('bell')}${t.notifications.unread ? `<span class="dot">${t.notifications.unread}</span>` : ''}</button></header>
    ${S.stale ? '<div class="offline">Đang xem dữ liệu đã lưu — không có mạng</div>' : ''}
    ${pend ? `<div class="pend">${pend} đơn đang chờ đồng bộ khi có mạng</div>` : ''}
    <main id="view"></main></div>
    <button class="fab ${S.tab === 'me' ? 'hide' : ''}" data-act="newOrder" aria-label="Tạo đơn nhanh">${ico('plus')}</button>
    <nav class="tabs"><div class="in">${TABS.map(([k, l, i]) => `<button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ico(i)}${l}${k === 'orders' && t.actions.deposits_due.length ? `<span class="badge">${t.actions.deposits_due.length}</span>` : ''}</button>`).join('')}</div></nav>`;
  view();
}
const V = { today: vToday, orders: vOrders, team: vTeam, contacts: vContacts, me: vMe };
async function view() {
  const el = $('#view'); if (!el) return;
  try { el.innerHTML = await V[S.tab](); } catch (e) { if (e.status !== 401) el.innerHTML = `<div class="card">${empty(e.message)}</div>`; }
}

/* ---------- Hôm nay ---------- */
function vToday() {
  const t = S.today, m = t.month, g = t.goal, a = t.actions;
  const ch = m.change_pct == null ? '' : `<span class="chip">${m.change_pct >= 0 ? '▲' : '▼'} ${Math.abs(m.change_pct)}% so với tháng trước</span>`;
  const due = a.deposits_due.map((o) => `<div class="item" data-act="order" data-id="${esc(o.id)}"><div class="av">₫</div><div class="mid"><b>${esc(o.customer)}</b><span>${esc(o.product)} · còn ${vnd(o.remaining)}</span></div><div class="end">${o.hours_left != null && o.hours_left <= 24 ? pill(o.hours_left <= 0 ? 'Quá hạn' : o.hours_left + ' giờ nữa', 'p-bad') : pill('Hạn ' + fmt(o.due_at), 'p-warn')}</div></div>`).join('');
  const leads = a.leads.map((c) => `<div class="item" data-act="contacts"><div class="av">${esc(initials(c.name))}</div><div class="mid"><b>${esc(c.name)}</b><span>L${c.level} · ${c.age_days} ngày trước${c.stale ? ' · cần liên hệ lại' : ''}</span></div><div class="end">${pill('Còn ' + c.days_left + ' ngày', c.days_left <= 7 ? 'p-bad' : 'p-info')}</div></div>`).join('');
  return `
  <div class="card hero"><div class="lbl">Hoa hồng tạm tính tháng ${esc(m.key.slice(5))}/${esc(m.key.slice(0, 4))}</div><div class="big">${vnd(m.commission)}</div>${ch}
    <div class="row"><div><b>${m.orders}</b><span>đơn thanh toán</span></div><div><b>${vnd(m.revenue)}</b><span>doanh thu</span></div><div><b>${vnd(m.pending_commission)}</b><span>chờ hoàn cọc (${m.pending_orders})</span></div></div></div>
  <div class="card"><h3>Mục tiêu tháng <button class="btn sm ghost" data-act="goal">Đổi</button></h3>
    <div class="bar ${g.pct >= 100 ? 'ok' : ''}"><i style="width:${g.pct}%"></i></div>
    <div class="goal-row"><span><b>${g.pct}%</b> · ${vnd(g.achieved)} / ${vnd(g.target)}</span><span>${g.remaining ? 'Còn ' + vnd(g.remaining) : 'Đã đạt 🎉'}</span></div></div>
  ${t.next_step ? `<div class="card next"><b>${esc(t.next_step.title)}</b><div style="font-size:13px;margin-top:2px">${esc(t.next_step.body)}</div></div>` : ''}
  <div class="card"><h3>Việc cần làm hôm nay</h3>
    ${due || leads ? `<div class="list">${due}${leads}</div>` : empty('Không có việc gấp. Tạo đơn mới hoặc chia sẻ link giới thiệu nhé!')}
    ${a.leads_total > a.leads.length ? `<div class="empty">Và ${a.leads_total - a.leads.length} contact khác</div>` : ''}</div>
  <div class="card"><h3>Đội nhóm của tôi <button class="btn sm ghost" data-act="tab" data-tab="team">Xem</button></h3>
    <div class="tiles"><div class="tile"><b>${t.team.size}</b><span>thành viên</span></div><div class="tile"><b>${t.team.active}</b><span>đang hoạt động</span></div><div class="tile"><b>${t.team.at_risk}</b><span>cần hỗ trợ</span></div></div>
    <div class="goal-row"><span>Doanh thu đội tháng này</span><b>${vnd(t.team.month_revenue)}</b></div></div>`;
}

/* ---------- Đơn hàng ---------- */
async function vOrders() {
  S.orders = await load('orders_' + S.orderFilter, '/orders?size=100' + (S.orderFilter ? '&status=' + S.orderFilter : ''));
  const o = S.orders;
  const chips = [['', 'Tất cả'], ['paid', 'Đã thanh toán'], ['deposited', 'Đã cọc'], ['cancelled', 'Đã huỷ']].map(([k, l]) => `<button class="${S.orderFilter === k ? 'on' : ''}" data-act="ofilter" data-k="${k}">${l}</button>`).join('');
  const q = outbox().map((x) => `<div class="item"><div class="av">⏳</div><div class="mid"><b>${esc(x.body.customer.name)}</b><span>Chờ đồng bộ · ${vnd(x.body.amount)}</span></div><div class="end">${pill('Offline', 'p-warn')}</div></div>`).join('');
  return `<div class="chips">${chips}</div><div class="card">${q || o.items.length ? `<div class="list">${q}${o.items.map((x) => `<div class="item" data-act="order" data-id="${esc(x.id)}"><div class="av">${esc(initials(x.customer.name))}</div><div class="mid"><b>${esc(x.customer.name)}</b><span>${esc(x.product_name)} · ${fmt(x.created_at)}</span></div><div class="end">${vnd(x.amount)}<br>${pill(...ORDER_ST[x.status] || [x.status, 'p-mut'])}</div></div>`).join('')}</div>` : empty('Chưa có đơn hàng. Nhấn + để tạo đơn đầu tiên.')}</div>`;
}
function orderSheet(id) {
  const o = (S.orders && S.orders.items.find((x) => x.id === id)); if (!o) return toast('Mở tab Đơn hàng để xem chi tiết');
  const rest = o.amount - o.deposit_amount;
  const s = sheet(`<h2>Đơn ${esc(o.id)}<button class="x" data-act="close">✕</button></h2>
    <div class="card" style="background:#f8fafc"><div class="list">
      <div class="item"><div class="mid"><span>Khách hàng</span><b>${esc(o.customer.name)}</b></div><a class="btn sm ghost" href="tel:${esc(o.customer.phone)}">${ico('phone')} ${esc(o.customer.phone)}</a></div>
      <div class="item"><div class="mid"><span>Sản phẩm</span><b>${esc(o.product_name)}</b></div></div>
      <div class="item"><div class="mid"><span>Giá trị đơn</span><b>${vnd(o.amount)}</b></div>${pill(...ORDER_ST[o.status] || [o.status, 'p-mut'])}</div>
      ${o.order_type === 'deposit' ? `<div class="item"><div class="mid"><span>Đã cọc / còn lại</span><b>${vnd(o.deposit_amount)} / ${vnd(rest)}</b></div>${o.due_at && o.status === 'deposited' ? `<span class="pill p-warn">Hạn ${fmt(o.due_at)}</span>` : ''}</div>` : ''}
      <div class="item"><div class="mid"><span>Hoa hồng tạm tính${o.commission_rate != null ? ' (' + o.commission_rate + '%)' : ''}</span><b>${vnd(o.commission_estimated)}</b></div></div>
      <div class="item"><div class="mid"><span>Tạo lúc</span><b>${fmt(o.created_at)}</b></div></div></div></div>
    ${o.status === 'deposited' ? `<button class="btn block" data-act="completeDeposit" data-id="${esc(o.id)}">Hoàn thiện cọc (${vnd(rest)})</button>` : ''}`);
  return s;
}

/* ---------- Tạo đơn nhanh ---------- */
async function newOrder() {
  if (!S.catalog) { try { S.catalog = await load('catalog', '/catalog'); } catch (e) { return toast(e.message); } }
  const groups = {}; S.catalog.lines.forEach((l) => (groups[l.group] = groups[l.group] || []).push(l));
  const opts = Object.entries(groups).map(([g, ls]) => `<optgroup label="${esc(S.catalog.groups[g] || g)}">${ls.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</optgroup>`).join('');
  const sh = sheet(`<h2>Tạo đơn nhanh<button class="x" data-act="close">✕</button></h2>
    <form id="of" style="display:grid;gap:12px">
      <div class="fld"><label>Sản phẩm</label><select name="line" id="o-line">${opts}</select></div>
      <div class="fld" id="o-vwrap"><label>Gói / biến thể</label><select name="variant" id="o-var"></select></div>
      <div class="fld"><label>Giá trị đơn (VND)</label><input name="amount" id="o-amt" inputmode="numeric" required placeholder="0"></div>
      <div class="seg" id="o-type"><button type="button" class="on" data-v="full">Thanh toán đủ</button><button type="button" data-v="deposit">Đặt cọc</button></div>
      <div class="fld hide" id="o-dwrap"><label>Tiền cọc (VND)</label><input name="deposit" id="o-dep" inputmode="numeric" placeholder="0"></div>
      <div class="two"><div class="fld"><label>Tên khách *</label><input name="cname" required autocomplete="off"></div><div class="fld"><label>SĐT khách *</label><input name="cphone" type="tel" required autocomplete="off"></div></div>
      <div class="two"><div class="fld"><label>Email (không bắt buộc)</label><input name="cemail" type="email"></div><div class="fld"><label>Voucher</label><input name="voucher"></div></div>
      <div class="est" id="o-est"></div><div class="err" id="o-err"></div>
      <button class="btn block" id="o-go">Tạo đơn</button>
      <p style="margin:0;font-size:11px;color:var(--mut);text-align:center">Chế độ giả lập: đơn được ghi nhận ngay, chưa đối soát với hệ thống CRM. Mất mạng đơn sẽ được lưu và tự gửi lại.</p></form>`);
  let type = 'full';
  const line = () => S.catalog.lines.find((l) => l.id === $('#o-line').value);
  const fill = () => {
    const l = line(); const v = $('#o-var');
    $('#o-vwrap').classList.toggle('hide', !l.variants.length);
    v.innerHTML = l.variants.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} — ${vnd(x.price)}</option>`).join('');
    price();
  };
  const price = () => { const l = line(); const v = l.variants.find((x) => x.id === $('#o-var').value); $('#o-amt').value = v ? v.price : ''; est(); };
  const est = () => {
    const l = line(); const amt = +String($('#o-amt').value).replace(/\D/g, '') || 0; const box = $('#o-est');
    box.textContent = l.rate == null ? 'Dòng sản phẩm này chưa có hệ số hoa hồng (n/a).' : `Hoa hồng tạm tính: ${vnd((amt * l.rate) / 100)} (${l.rate}%)`;
    box.style.background = l.rate == null ? 'var(--warn-l)' : ''; box.style.color = l.rate == null ? '#92400e' : '';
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
      if (er.network) { cset('outbox', [...outbox(), { body, at: Date.now() }]); closeSheet(); toast('Mất mạng — đã lưu đơn, sẽ tự gửi khi có mạng'); shell(); }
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
    q = q.filter((y) => y !== x && y.body.client_ref !== x.body.client_ref); cset('outbox', q);
  }
  if (sent) { toast(`Đã đồng bộ ${sent} đơn`); await refresh(); }
}

/* ---------- Đội nhóm ---------- */
async function vTeam() {
  const seg = `<div class="seg"><button class="${S.teamTab === 'team' ? 'on' : ''}" data-act="teamtab" data-k="team">Đội của tôi</button><button class="${S.teamTab === 'rank' ? 'on' : ''}" data-act="teamtab" data-k="rank">Xếp hạng</button></div>`;
  return seg + (S.teamTab === 'rank' ? await vRank() : await vMyTeam());
}
const treeRows = (nodes, depth = 0) => nodes.map((n) => `<div class="item" style="cursor:default;padding-left:${depth * 18}px"><div class="av">${esc(initials(n.name))}</div><div class="mid"><b>${esc(n.name)}</b><span>${esc(n.code)} · L${n.level}${n.size ? ' · ' + n.size + ' thành viên dưới' : ''}</span></div><div class="end">${vnd(n.team_revenue)}</div></div>` + treeRows(n.children, depth + 1)).join('');
async function vMyTeam() {
  S.team = await load('team', '/team'); const t = S.team;
  let net = null; try { net = await load('network', '/network'); } catch { /* offline */ }
  const rows = t.rows.map((r) => `<div class="item" style="cursor:default"><div class="av">${esc(initials(r.name))}</div><div class="mid"><b>${esc(r.name)}</b><span>${esc(r.code)} · L${r.level} · ${esc(r.province || '')}</span></div><div class="end">${vnd(r.month_revenue)}<br>${pill(...(STATUS[r.status_layer] || ['—', 'p-mut']))}</div></div>`).join('');
  return `<div class="card hero"><div class="lbl">Doanh thu đội tháng này</div><div class="big">${vnd(t.month_revenue)}</div><span class="chip">${t.size} thành viên trực tiếp (N-1)</span></div>
    ${t.concentration_alert ? `<div class="alert">⚠️ Một thành viên đang chiếm ${Math.round(t.concentration * 100)}% doanh thu đội. Hãy hỗ trợ thêm các thành viên khác để đội vững hơn.</div>` : ''}
    <button class="btn block" data-act="invite">${ico('share')} Mời đại sứ mới</button>
    <div class="card">${t.rows.length ? `<div class="list">${rows}</div>` : empty('Chưa có thành viên. Chia sẻ link tuyển dụng để xây đội nhóm.')}</div>
    ${net && net.size > t.size ? `<div class="card"><h3>Cây đội nhóm (${net.size} thành viên)</h3><div class="list">${treeRows(net.children)}</div></div>` : ''}`;
}
async function vRank() {
  const d = await load('rank', '/leaderboard'); const me = S.today.me;
  const m = d.me || {};
  const list = (arr, mode) => arr.map((r) => `<div class="item" style="cursor:default${r.id === me.id ? ';background:var(--pri-l);border-radius:12px;padding-left:8px;padding-right:8px' : ''}"><div class="av" style="${r.rank <= 3 ? 'background:#fde68a;color:#92400e' : ''}">${r.rank}</div><div class="mid"><b>${esc(r.name)}${r.id === me.id ? ' (bạn)' : ''}</b><span>${esc(r.province || '')}</span></div><div class="end">${mode === 'stu' ? r.students + ' HV' : vnd(r.revenue)}</div></div>`).join('');
  const grp = Object.entries(d.by_group).map(([g, l]) => `<div class="card"><h3>${esc((S.catalog && S.catalog.groups[g]) || { funix: 'FUNiX', hocmai: 'HOCMAI', icanconnect: 'ICANCONNECT' }[g] || g)} — Top 3</h3><div class="list">${list(l)}</div></div>`).join('');
  return `<div class="card hero"><div class="lbl">Thứ hạng của bạn tháng ${esc((d.period.month || '').slice(5))}/${esc((d.period.month || '').slice(0, 4))}</div><div class="big">${m.revenue_rank ? '#' + m.revenue_rank : 'Chưa xếp hạng'}</div><span class="chip">${m.revenue_rank ? 'Doanh thu ' + vnd(m.revenue) + ' · ' + m.students + ' học viên' : 'Hãy có đơn thanh toán đầu tiên của tháng!'} · ${d.participants} đại sứ có doanh số</span></div>
    <div class="card"><h3>Top 10 doanh thu</h3>${d.top_revenue.length ? `<div class="list">${list(d.top_revenue)}</div>` : empty('Chưa có đơn thanh toán trong tháng')}</div>
    <div class="card"><h3>Top 10 số học viên</h3>${d.top_students.length ? `<div class="list">${list(d.top_students, 'stu')}</div>` : empty('Chưa có dữ liệu')}</div>${grp}`;
}

/* ---------- Contact tuyển dụng ---------- */
async function vContacts() {
  S.contacts = await load('contacts', '/contacts'); const c = S.contacts;
  const lv = (x) => [0, 1, 2, 3].map((n) => `<option value="${n}" ${x.level === n ? 'selected' : ''}>L${n} ${['Lead', 'Connected', 'Contacted', 'Confirmed'][n]}</option>`).join('');
  const rows = c.items.map((x) => `<div class="item" style="cursor:default"><div class="av">${esc(initials(x.name))}</div><div class="mid"><b>${esc(x.name)} ${x.duplicate ? pill('Trùng', 'p-warn') : ''}</b><span>${x.registered ? 'Đã đăng ký mã' : x.age_days + ' ngày · còn ' + x.days_left + ' ngày giữ lead'}</span>
    ${x.registered ? '' : `<select data-act-change="clevel" data-id="${esc(x.id)}" style="margin-top:6px;padding:4px 8px;border-radius:8px;border:1px solid var(--line)">${lv(x)}</select>`}</div>
    ${x.phone ? `<a class="icon-btn" href="tel:${esc(x.phone)}" aria-label="Gọi">${ico('phone')}</a>` : ''}</div>`).join('');
  return `<button class="btn block" data-act="addContact">${ico('plus')} Thêm contact tuyển dụng</button><div class="card">${c.items.length ? `<div class="list">${rows}</div>` : empty('Chưa có contact. Người điền landing page qua link của bạn sẽ hiện ở đây.')}</div>`;
}
function addContact() {
  const sh = sheet(`<h2>Thêm contact<button class="x" data-act="close">✕</button></h2><form id="cf" style="display:grid;gap:12px">
    <div class="fld"><label>Họ tên *</label><input name="name" required></div><div class="fld"><label>SĐT</label><input name="phone" type="tel"></div><div class="fld"><label>Email</label><input name="email" type="email"></div>
    <div class="err" id="ce"></div><button class="btn block">Lưu</button></form>`);
  $('#cf').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/contacts', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast(r.duplicate ? 'Đã lưu — contact này bị trùng' : 'Đã thêm contact'); S.contacts = null; refresh(); } catch (er) { $('#ce').textContent = er.message; } };
}

/* ---------- Tôi ---------- */
async function vMe() {
  const me = S.today.me;
  if (!S.lib) { try { S.lib = await load('library', '/library'); } catch { S.lib = { scripts: [], slides: [] }; } }
  const link = S.qrTab === 'sell' ? me.affiliate_link : me.recruit_link;
  const scripts = (S.lib.scripts || []).map((s) => `<div class="script"><b>${esc(s.title)}</b><p>${esc(s.body)}</p><button class="btn sm ghost" data-act="copyText" data-text="${esc(s.body)}">${ico('copy')} Sao chép</button></div>`).join('');
  return `<div class="card"><div class="item" style="cursor:default"><div class="av">${esc(initials(me.name))}</div><div class="mid"><b>${esc(me.name)}</b><span>${esc(me.code)} · ${esc(me.province || '')}</span></div>${pill(...(STATUS[me.status_layer] || ['—', 'p-mut']))}</div></div>
    <div class="card"><h3>Mã QR & link của tôi</h3><div class="seg"><button class="${S.qrTab === 'sell' ? 'on' : ''}" data-act="qrtab" data-k="sell">Bán hàng</button><button class="${S.qrTab === 'recruit' ? 'on' : ''}" data-act="qrtab" data-k="recruit">Tuyển dụng</button></div>
      <div class="qr"><img alt="Mã QR" src="/api/agent/qr.svg?t=${S.qrTab === 'sell' ? 'sell' : 'recruit'}&v=${esc(me.code)}"><div class="linkbox"><input readonly value="${esc(link)}" onclick="this.select()"></div>
      <div class="two" style="width:100%"><button class="btn ghost" data-act="copyText" data-text="${esc(link)}">${ico('copy')} Sao chép</button><button class="btn" data-act="share" data-text="${esc(link)}">${ico('share')} Chia sẻ</button></div></div></div>
    <div class="card"><h3>Chiến dịch & tài nguyên</h3><div class="list">
      <a class="item" href="/campaigns.html" style="text-decoration:none;color:inherit"><div class="mid"><b>Chiến dịch</b><span>Sản phẩm, chính sách, tài liệu từng chiến dịch</span></div></a>
      <div class="item" data-act="rates"><div class="mid"><b>Bảng hoa hồng theo sản phẩm</b><span>% hoa hồng từng dòng sản phẩm</span></div></div>
      <a class="item" href="/resources.html" style="text-decoration:none;color:inherit"><div class="mid"><b>Tài nguyên nội dung</b><span>Hình ảnh, bài viết, tài liệu bán hàng</span></div></a>
      <a class="item" href="/announcements.html" style="text-decoration:none;color:inherit"><div class="mid"><b>Thông báo từ Galaxy Education</b></div></a></div></div>
    <div class="card"><h3>Kịch bản tư vấn</h3>${scripts || empty('Chưa có kịch bản')}</div>
    <div class="card"><div class="list"><div class="item" data-act="goal"><div class="mid"><b>Mục tiêu hoa hồng tháng</b><span>${vnd(S.today.goal.target)}</span></div></div><div class="item" data-act="pw"><div class="mid"><b>Đổi mật khẩu</b></div></div><div class="item" data-act="logout"><div class="mid"><b style="color:var(--bad)">Đăng xuất</b></div></div></div></div>`;
}

/* ---------- Sheets nhỏ ---------- */
function goalSheet() {
  sheet(`<h2>Mục tiêu hoa hồng tháng<button class="x" data-act="close">✕</button></h2><form id="gf" style="display:grid;gap:12px"><div class="fld"><label>Mục tiêu (VND)</label><input name="t" inputmode="numeric" value="${S.today.goal.target}" required></div><div class="err" id="ge"></div><button class="btn block">Lưu</button></form>`);
  $('#gf').onsubmit = async (e) => { e.preventDefault(); try { await api('/goal', { method: 'PUT', body: { target: +String(new FormData(e.target).get('t')).replace(/\D/g, '') } }); closeSheet(); await refresh(); } catch (er) { $('#ge').textContent = er.message; } };
}
function pwSheet(force) {
  sheet(`<h2>${force ? 'Đặt mật khẩu mới' : 'Đổi mật khẩu'}${force ? '' : '<button class="x" data-act="close">✕</button>'}</h2>${force ? '<p style="margin:0;font-size:13px;color:var(--mut)">Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu riêng để tiếp tục.</p>' : ''}
    <form id="pf" style="display:grid;gap:12px"><div class="fld"><label>Mật khẩu hiện tại</label><input name="current" type="password" required autocomplete="current-password"></div><div class="fld"><label>Mật khẩu mới (tối thiểu 8 ký tự)</label><input name="next" type="password" minlength="8" required autocomplete="new-password"></div><div class="err" id="pe"></div><button class="btn block">Lưu</button></form>`, { lock: !!force });
  $('#pf').onsubmit = async (e) => { e.preventDefault(); try { await api('/auth/change-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast('Đã đổi mật khẩu'); S.today.me.must_change_password = false; } catch (er) { $('#pe').textContent = er.message; } };
}
async function notifSheet() {
  let list; try { list = await load('notifs', '/notifications'); } catch (e) { return toast(e.message); }
  sheet(`<h2>Thông báo<button class="x" data-act="close">✕</button></h2>${list.length ? list.map((n) => `<div class="nt ${n.read ? '' : 'unread'}"><b>${esc(n.title)}</b>${esc(n.body)}<span>${fmt(n.created_at)}</span></div>`).join('') : empty('Chưa có thông báo')}`);
  if (list.some((n) => !n.read)) { try { await api('/notifications/read', { method: 'POST', body: {} }); S.today.notifications.unread = 0; shell(); } catch { /* offline */ } }
}
async function rates() {
  try { S.catalog = S.catalog || await load('catalog', '/catalog'); } catch (e) { return toast(e.message); }
  const groups = {}; S.catalog.lines.forEach((l) => (groups[l.group] = groups[l.group] || []).push(l));
  const names = { funix: 'FUNiX', hocmai: 'HOCMAI', icanconnect: 'ICANCONNECT' };
  sheet(`<h2>Bảng hoa hồng${S.catalog.period ? ' · kỳ ' + esc(S.catalog.period) : ''}<button class="x" data-act="close">✕</button></h2>
    <p style="margin:0;font-size:12px;color:var(--mut)">Hoa hồng = giá trị đơn × % của dòng sản phẩm. Số liệu tạm tính, đối soát cuối kỳ.</p>
    ${Object.entries(groups).map(([g, ls]) => `<div class="card" style="background:#f8fafc"><h3>${esc(names[g] || g)}</h3><div class="list">${ls.map((l) => `<div class="item" style="cursor:default"><div class="mid"><b>${esc(l.name)}</b></div><div class="end">${l.rate == null ? pill('n/a', 'p-mut') : pill(l.rate + '%', 'p-ok')}</div></div>`).join('')}</div></div>`).join('')}`);
}
async function share(text) {
  try { if (navigator.share) return await navigator.share({ title: 'Galaxy Education', text: 'Đăng ký / tìm hiểu cùng Galaxy Education', url: text }); } catch { return; }
  copy(text);
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Đã sao chép'); } catch { toast('Không sao chép được — hãy giữ để chọn'); } }

/* ---------- Actions ---------- */
async function refresh() { S.stale = false; try { S.today = await load('today', '/today'); } catch (e) { if (e.status === 401) return; } shell(); }
const acts = {
  tab: (el) => { S.tab = el.dataset.tab; history.replaceState(null, '', '#' + S.tab); shell(); window.scrollTo(0, 0); },
  contacts: () => acts.tab({ dataset: { tab: 'contacts' } }),
  ofilter: (el) => { S.orderFilter = el.dataset.k; view(); },
  order: async (el) => { if (!S.orders) { try { S.orders = await load('orders_', '/orders?size=100'); } catch (e) { return toast(e.message); } } orderSheet(el.dataset.id); },
  rates, newOrder, addContact, goal: goalSheet, pw: () => pwSheet(false), notifs: notifSheet, close: closeSheet,
  teamtab: (el) => { S.teamTab = el.dataset.k; view(); },
  qrtab: (el) => { S.qrTab = el.dataset.k; view(); },
  copyText: (el) => copy(el.dataset.text), share: (el) => share(el.dataset.text),
  invite: () => share(S.today.me.recruit_link),
  logout: async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } wipe(); S.catalog = S.lib = S.orders = S.team = S.contacts = null; showLogin(); },
  completeDeposit: async (el) => {
    if (!confirm('Xác nhận khách đã thanh toán phần còn lại?')) return; el.disabled = true;
    try { await api(`/orders/${el.dataset.id}/complete-deposit`, { method: 'POST', body: {} }); closeSheet(); toast('Đã hoàn thiện cọc'); S.orders = null; await refresh(); } catch (e) { toast(e.message); el.disabled = false; }
  },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && acts[el.dataset.act]) { e.preventDefault(); acts[el.dataset.act](el); } });
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-act-change="clevel"]'); if (!el) return;
  try { await api('/contacts/' + el.dataset.id, { method: 'PATCH', body: { level: +el.value } }); toast('Đã cập nhật'); } catch (er) { toast(er.message); }
});

/* ---------- Boot ---------- */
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
