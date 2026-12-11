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

const S = { tab: 'today', today: null, stale: false, orders: null, orderFilter: '', team: null, contacts: null, catalog: null, lib: null, notifs: null, qrTab: 'sell', teamTab: 'team', orderBrand: '', cTab: 'cust', prospects: null, scope: 'me', camp: null, contents: null, resCamp: '', resCat: '', noticeFilter: '', notices: null, resSec: 'admission', resBrand: '', rankTab: 'sales', icanTab: 'new', icanQ: {}, icanPage: 0, icanSize: 10, ican: null };
const TABS = [['today', 'Hôm nay', 'home'], ['orders', 'Đơn hàng', 'bag'], ['team', 'Đội nhóm', 'users'], ['contacts', 'Contact', 'contact'], ['me', 'Tôi', 'user']];
const LVN = { 0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered', 5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted' };
const STATUS = { new: ['New', 'p-info'], core: ['Core', 'p-ok'], at_risk: ['At-risk', 'p-warn'], inactive: ['Inactive', 'p-bad'], churned: ['Churned', 'p-mut'] };
const SUBPAGES = ['campaigns', 'resources', 'notices', 'rates', 'ican'];
// Thương hiệu: tên, màu, logo cắt từ bộ nhận diện Galaxy Education
const BR = { hocmai: { n: 'HOCMAI', c: 'b-hm', logo: '/brand-hocmai.png' }, icanconnect: { n: 'ICAN', c: 'b-ic', logo: '/brand-ican.png' }, funix: { n: 'FUNiX', c: 'b-fx', logo: '/brand-funix.png' }, program: { n: 'Chương trình chung', c: 'b-pg', logo: '' } };
const BR_ORDER = ['hocmai', 'icanconnect', 'funix'];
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
const avatar = (me, cls = '') => me.avatar ? `<div class="avt img ${cls}"><img src="${esc(me.avatar)}" alt=""></div>` : `<div class="avt ${cls}">${esc(initials(me.name))}</div>`;
const firstName = (n) => String(n || '').trim().split(/\s+/).slice(-2).join(' ');

/* ---------- Đăng nhập ---------- */
function showLogin(msg) {
  closeSheet(); S.today = null;
  root.innerHTML = `<div class="login"><div class="lg-glow"></div>
    <main class="lg-card"><form id="lf" autocomplete="on">
      <img class="lg-logo" src="/ge-logo-full.png" alt="Galaxy Online Education, ICAN, HOCMAI, FUNiX">
      <div class="lg-head"><span class="eyebrow">Cổng Đại sứ Giáo dục</span><h1>Chào mừng trở lại</h1><p>Đăng nhập bằng mã đại sứ, email hoặc số điện thoại đã đăng ký.</p></div>
      <div class="fld ic"><label for="l-login">Mã đại sứ, email hoặc SĐT</label><div class="inp">${ico('user')}<input id="l-login" name="login" required autocomplete="username" placeholder="GE-10001" autocapitalize="off"></div></div>
      <div class="fld ic"><label for="l-pw">Mật khẩu</label><div class="inp">${ico('lock')}<input id="l-pw" name="password" type="password" required autocomplete="current-password" placeholder="Nhập mật khẩu"><button type="button" class="eye" data-act="togglePw" aria-label="Hiện mật khẩu">${ico('eye')}</button></div></div>
      <div class="err" id="le">${esc(msg || '')}</div>
      <button class="btn block lg-btn">Đăng nhập</button>
      <p class="lg-reg">Chưa có mã đại sứ? <a href="/register-agent.html">Đăng ký ngay</a></p></form></main>
    <ul class="lg-feats"><li>${ico('chart')}Hoa hồng tạm tính theo từng đơn</li><li>${ico('users')}Đội nhóm và xếp hạng theo tháng</li><li>${ico('qr')}Mã QR và link giới thiệu cá nhân</li></ul>
    <footer class="lg-foot">Hotline hỗ trợ đại sứ: <a href="tel:0977515855">0977 515 855</a></footer></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const b = $('#lf .btn'); b.disabled = true; $('#le').textContent = '';
    try { const r = await api('/auth/login', { method: 'POST', body: f }); wipe(); S.catalog = S.lib = S.orders = S.team = S.contacts = S.camp = S.contents = S.ican = S.notices = null; await boot(r.must_change_password); }
    catch (er) { $('#le').textContent = er.message; b.disabled = false; }
  };
}

/* ---------- Khung ứng dụng ---------- */
const TITLES = {
  today: () => ['Tổng quan', (() => { const d = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }); return d.charAt(0).toUpperCase() + d.slice(1); })()],
  orders: () => ['Đơn hàng', 'Theo dõi đơn của bạn và hoàn thiện cọc'],
  team: () => S.teamTab === 'rank' ? ['Xếp hạng', 'Bảng xếp hạng tuyển sinh và tuyển dụng theo tháng'] : ['Đội nhóm', 'Thành viên trực tiếp và doanh thu của đội'],
  contacts: () => ['Contact', 'Khách hàng tiềm năng và contact tuyển dụng'],
  me: () => ['Hồ sơ và công cụ', 'Thông tin cá nhân, mã QR, kịch bản tư vấn và tài nguyên'],
  campaigns: () => ['Chiến dịch', 'Chiến dịch theo thương hiệu và chương trình thi đua của Galaxy Education'],
  resources: () => ['Tài nguyên nội dung', 'Nội dung tuyển sinh và tuyển dụng sẵn sàng để đăng, kèm link giới thiệu của bạn'],
  rates: () => ['Bảng hoa hồng', '%DSC cố định, hệ số và %DSC tháng hiện tại theo từng sản phẩm'],
  ican: () => ['ICAN Learning Platform', 'Tạo tài khoản học ICAN, quản lý kho tài khoản và theo dõi học tập'],
  notices: () => ['Thông báo từ Galaxy Education', 'Thông báo chương trình, đơn hàng, đội nhóm và khách hàng'],
};
// Trạng thái giao diện (thu gọn sidebar, nhóm menu) giữ qua các lần mở
const UI = (() => { try { return JSON.parse(localStorage.getItem('ams_ui')) || {}; } catch { return {}; } })();
const saveUI = () => { try { localStorage.setItem('ams_ui', JSON.stringify(UI)); } catch { /* quota */ } };
UI.grp = UI.grp || {};
let lastTab = null;
function sideNav() {
  const t = S.today, sub = (n) => (n ? `<span class="bg">${n}</span>` : '');
  const active = (k) => (k === 'rank' ? S.tab === 'team' && S.teamTab === 'rank' : k === 'team' ? S.tab === 'team' && S.teamTab !== 'rank' : S.tab === k);
  const item = (k, label, icon, extra = '', act = 'go', on = active(k)) => `<button data-act="${act}" data-k="${k}" class="ni ${on ? 'on' : ''}" title="${esc(label)}">${ico(icon)}<span class="lb">${label}</span>${extra}</button>`;
  const grp = (id, label, body) => `<div class="grp ${UI.grp[id] ? 'shut' : ''}" data-g="${id}"><button class="grp-h" data-act="grp" data-k="${id}"><span>${label}</span>${ico('chev')}</button><div class="grp-b"><div>${body}</div></div></div>`;
  const dep = t.actions.deposits_due.length, un = t.notifications.unread;
  return `<i class="ind"></i>`
    + grp('work', 'Làm việc', item('today', 'Tổng quan', 'home') + item('orders', 'Đơn hàng', 'bag', sub(dep)) + item('team', 'Đội nhóm', 'users') + item('rank', 'Xếp hạng', 'trophy') + item('contacts', 'Contact', 'contact'))
    + grp('res', 'Tài nguyên', item('campaigns', 'Chiến dịch', 'megaphone') + item('resources', 'Tài nguyên nội dung', 'book') + item('rates', 'Bảng hoa hồng', 'percent') + item('notices', 'Thông báo từ Galaxy', 'bell', sub(un)))
    + grp('ican', 'ICAN Learning Platform', [['new', 'Tạo mới tài khoản ICAN', 'plus'], ['store', 'Kho tài khoản ICAN', 'users'], ['study', 'Thông tin học tập ICAN', 'school']].map(([k, l, i]) => item(k, l, i, '', 'icanGo', S.tab === 'ican' && S.icanTab === k)).join(''))
    + grp('acc', 'Tài khoản', item('me', 'Hồ sơ và mã QR', 'user'));
}
// Thanh chỉ báo trượt tới mục đang chọn
function moveInd(instant) {
  const nav = $('.side nav'), ind = nav && $('.ind', nav), on = nav && $('.ni.on', nav); if (!ind) return;
  const vis = on && on.offsetParent && !on.closest('.grp.shut');
  if (!vis) { ind.style.opacity = 0; return; }
  if (instant) ind.style.transition = 'none';
  ind.style.opacity = 1; ind.style.transform = `translateY(${on.offsetTop}px)`; ind.style.height = on.offsetHeight + 'px';
  if (instant) { ind.offsetHeight; ind.style.transition = ''; }
}
function shell() {
  const t = S.today, me = t.me, pend = outbox().length;
  const [title, subt] = TITLES[S.tab]();
  const sub = SUBPAGES.includes(S.tab);
  const bell = `<button class="icon-btn" data-act="go" data-k="notices" aria-label="Thông báo">${ico('bell')}${t.notifications.unread ? `<span class="dot">${t.notifications.unread}</span>` : ''}</button>`;
  const tabOn = (k) => (k === 'me' ? S.tab === 'me' || sub : S.tab === k);
  const parts = {
    sme: `<div class="who">${avatar(me)}<div class="t"><b>${esc(me.name)}</b>${idLines(me)}</div></div><div class="me-f">${stPill(me.status_layer)}<button class="out" data-act="logout" title="Đăng xuất">${ico('logout')}<span class="lb">Đăng xuất</span></button></div>`,
    mh: `<div class="who">${avatar(me)}<div class="t"><b>${esc(me.name)}</b>${idLines(me)}</div></div>${bell}`,
    tb: `<div><h1>${esc(title)}</h1><p>${esc(subt)}</p></div><div class="act"><button class="btn" data-act="newOrder">${ico('plus')}Tạo đơn nhanh</button>${bell}</div>`,
    bn: `${S.stale ? '<div class="banner off">Đang xem dữ liệu đã lưu vì không có mạng</div>' : ''}${pend ? `<div class="banner pend">${pend} đơn đang chờ đồng bộ khi có mạng</div>` : ''}${sub ? `<div class="subhead only-m"><button data-act="go" data-k="me" aria-label="Quay lại">${ico('back')}</button><div><b>${esc(title)}</b></div></div>` : ''}`,
    tabs: TABS.map(([k, l, i]) => `<button data-act="go" data-k="${k}" class="${tabOn(k) ? 'on' : ''}">${ico(i)}${l}${k === 'orders' && t.actions.deposits_due.length ? `<span class="badge">${t.actions.deposits_due.length}</span>` : ''}</button>`).join(''),
  };
  const navHtml = sideNav();
  if (!$('.shell', root)) {
    root.innerHTML = `<div class="shell ${UI.rail ? 'rail' : ''}">
    <aside class="side"><div class="brand"><img src="/ge-wordmark.png" alt="Galaxy Online Education"><img class="mark" src="/icon-192.png" alt=""><small>Cổng Đại sứ</small><button class="rail-btn" data-act="rail" title="Thu gọn hoặc mở rộng menu" aria-label="Thu gọn menu">${ico('panel')}</button></div>
      <nav>${navHtml}</nav><div class="me" id="sme">${parts.sme}</div></aside>
    <div class="main">
      <div class="mbrand"><img src="/ge-wordmark.png" alt="Galaxy Online Education"></div>
      <header class="mhead" id="mh">${parts.mh}</header>
      <div class="topbar" id="tb">${parts.tb}</div>
      <div id="bn">${parts.bn}</div>
      <div class="content" id="view"></div></div></div>
    <button class="fab" data-act="newOrder" aria-label="Tạo đơn nhanh">${ico('plus')}Tạo đơn</button>
    <nav class="tabs"><div class="in">${parts.tabs}</div></nav>`;
    $('.side nav').addEventListener('scroll', () => { UI.navTop = $('.side nav').scrollTop; }, { passive: true });
    $('.side nav').scrollTop = UI.navTop || 0;
    requestAnimationFrame(() => moveInd(true));
  } else {
    const nav = $('.side nav');
    if (nav.dataset.h !== navHtml) { const top = nav.scrollTop; nav.innerHTML = navHtml; nav.scrollTop = top; requestAnimationFrame(() => moveInd(true)); }
    else moveInd();
    for (const id of ['sme', 'mh', 'tb', 'bn']) { const el = $('#' + id); if (el.dataset.h !== parts[id]) { el.innerHTML = parts[id]; el.dataset.h = parts[id]; } }
    $('nav.tabs .in').innerHTML = parts.tabs;
  }
  $('.side nav').dataset.h = navHtml;
  $('.fab').classList.toggle('hide', S.tab === 'me' || sub);
  const changed = lastTab !== S.tab; lastTab = S.tab;
  view(changed);
}
const V = { today: vToday, orders: vOrders, team: vTeam, contacts: vContacts, me: vMe, campaigns: vCampaigns, resources: vResources, notices: vNotices, rates: vRates, ican: vIcan };
let viewSeq = 0;
async function view(enter) {
  const el = $('#view'); if (!el) return; const seq = ++viewSeq;
  if (enter) el.classList.add('busy');
  let html; try { html = await V[S.tab](); } catch (e) { if (e.status === 401) return; html = `<div class="card">${empty(e.message)}</div>`; }
  if (seq !== viewSeq) return; // người dùng đã chuyển trang khác
  el.innerHTML = html; el.classList.remove('busy');
  if (enter) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
}

/* ---------- Tổng quan ---------- */
function vToday() {
  const t = S.today, me = t.me, m = t.month, g = t.goal, a = t.actions, rp = t.reports, net = rp.network, pr = rp.prospects[S.scope];
  const perM = `tháng ${rp.month.slice(5)}/${rp.month.slice(0, 4)}`;
  const delta = m.change_pct == null ? '' : `<span class="delta ${m.change_pct >= 0 ? 'up' : 'dn'}">${m.change_pct >= 0 ? '▲' : '▼'} ${Math.abs(m.change_pct)}%</span> so với tháng trước`;
  // Vòng tiến độ mục tiêu
  const R = 52, C = 2 * Math.PI * R, pct = Math.min(100, g.pct || 0);
  const ring = `<div class="ring" role="img" aria-label="Đạt ${g.pct}% mục tiêu"><svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="${R}" class="rt"/><circle cx="64" cy="64" r="${R}" class="rv" stroke-dasharray="${C}" stroke-dashoffset="${C}" style="--off:${C * (1 - pct / 100)}"/></svg><div><b>${g.pct}%</b><span>mục tiêu</span></div></div>`;
  const hero = `<section class="hero">
    <div class="hero-l"><span class="hero-eb">${ico('spark')}${hello()}</span><h2>${esc(firstName(me.name))}, đây là bức tranh ${perM} của bạn</h2>
      <div class="hero-meta">${stPill(me.status_layer)}<span>L${me.level} ${esc(me.level_name || LVN[me.level] || '')}</span><span>Mã ${esc(me.code)}</span></div>
      <div class="qa">
        <button data-act="newOrder">${ico('plus')}<b>Tạo đơn</b><small>Ghi nhận đơn mới</small></button>
        <button data-act="copyLink">${ico('link')}<b>Link bán hàng</b><small>Sao chép link của bạn</small></button>
        <button data-act="invite">${ico('users')}<b>Mời đại sứ</b><small>Chia sẻ link tuyển dụng</small></button>
        <button data-act="go" data-k="rates">${ico('percent')}<b>Bảng hoa hồng</b><small>%DSC tháng này</small></button>
      </div></div>
    <div class="hero-r">${ring}<div class="hero-goal"><span>Hoa hồng tạm tính</span><b>${vnd(g.achieved)}</b><small>trên mục tiêu ${vnd(g.target)}</small>
      <em>${g.remaining ? 'Còn thiếu ' + vnd(g.remaining) : 'Đã đạt mục tiêu tháng'}</em><button class="lnk" data-act="goal">${ico('edit')}Đổi mục tiêu</button></div></div>
  </section>`;
  // Đường xu hướng nhỏ trong ô hoa hồng
  const tr = t.trend.map((x) => x.commission), tmax = Math.max(1, ...tr);
  const spark = tr.length > 1 ? `<svg class="spk" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polyline points="${tr.map((v, i) => `${(i / (tr.length - 1)) * 100},${30 - (v / tmax) * 26}`).join(' ')}"/></svg>` : '';
  const kp = (label, value, sub, icon, tone, extra = '') => `<div class="kpi k2 ${tone}"><div class="l"><i>${ico(icon)}</i>${esc(label)}</div><div class="v">${value}</div><div class="s">${sub || '&nbsp;'}</div>${extra}</div>`;
  const kpis = `<div class="kpis">
    ${kp('Hoa hồng tạm tính', vnd(m.commission), delta || 'Tháng này', 'cash', 'g', spark)}
    ${kp('Doanh số cá nhân', vnd(net.personal_revenue), `${m.orders} đơn đã thanh toán`, 'chart', 'b')}
    ${kp('Doanh số đội ngũ', vnd(net.team_revenue), `${net.total} đại sứ trong đội ngũ`, 'users', 'v')}
    ${kp('Chờ hoàn cọc', vnd(m.pending_commission), `${m.pending_orders} đơn hoa hồng dự kiến`, 'wallet', 'o')}</div>`;
  const meter = (v, max) => `<div class="mt"><i style="width:${max ? Math.min(100, Math.round((v / max) * 100)) : 0}%"></i></div>`;
  const funnel = `<div class="card strip">
    <div><span>Khách tiềm năng L0</span><b>${pr.l0}</b><small>Landing page và testsite</small></div>
    <div><span>Hoàn thành học thử L5</span><b>${pr.l5}${pr.cr != null ? `<em>${pr.cr}%</em>` : ''}</b>${meter(pr.l5, pr.l0)}</div>
    <div><span>Đại sứ mới mở mã</span><b>${net.new_this_month}</b><small>Trong đội ngũ, ${perM}</small></div>
    <div><span>Đại sứ đang hoạt động</span><b>${net.active}<em>/ ${net.total}</em></b>${meter(net.active, net.total)}</div></div>`;
  // Biểu đồ cột hoa hồng 6 tháng: một chuỗi, một màu, tooltip khi rê chuột
  const mx = Math.max(1, ...tr), step = mx > 0 ? Math.pow(10, Math.floor(Math.log10(mx))) : 1, top = Math.ceil(mx / step) * step || 1;
  const grid = [1, .5, 0].map((f) => `<div class="gl" style="bottom:${f * 100}%"><span>${f ? short(top * f) : '0'}</span></div>`).join('');
  const bars = t.trend.map((x, i) => { const now = i === t.trend.length - 1; return `<div class="c ${now ? 'now' : ''}" tabindex="0"><div class="b" style="height:${Math.max(1.5, (x.commission / top) * 100)}%">${now && x.commission ? `<em>${short(x.commission)}</em>` : ''}</div><div class="tip"><b>${vnd(x.commission)}</b>Tháng ${esc(x.key.slice(5))}/${esc(x.key.slice(0, 4))}</div><span>T${esc(x.key.slice(5))}</span></div>`; }).join('');
  const chart = `<div class="card"><h3>Hoa hồng tạm tính theo tháng<small>6 tháng gần nhất</small></h3><div class="bchart"><div class="plot">${grid}${bars}</div></div></div>`;
  // Việc cần làm
  const due = a.deposits_due.map((o) => { const hot = o.hours_left != null && o.hours_left <= 24; return `<div class="task ${hot ? 'hot' : ''}" data-act="order" data-id="${esc(o.id)}"><i>${ico('wallet')}</i><div class="mid"><b>Hoàn thiện cọc: ${esc(o.customer)}</b><span>${esc(o.product)}, còn lại ${vnd(o.remaining)}</span></div>${hot ? pill(o.hours_left <= 0 ? 'Quá hạn' : 'Còn ' + o.hours_left + ' giờ', 'p-bad') : pill('Hạn ' + fday(o.due_at), 'p-warn')}</div>`; }).join('');
  const leads = a.leads.map((c) => `<div class="task" data-act="go" data-k="contacts"><i class="c">${esc(initials(c.name))}</i><div class="mid"><b>${esc(c.name)}</b><span>Giai đoạn L${c.level}, nhận ${c.age_days} ngày trước${c.stale ? ', cần liên hệ lại' : ''}</span></div>${pill('Còn ' + c.days_left + ' ngày', c.days_left <= 7 ? 'p-bad' : 'p-info')}</div>`).join('');
  const nTask = a.deposits_due.length + a.leads_total;
  const tasks = `<div class="card"><h3>Việc cần làm hôm nay${nTask ? `<span class="cnt">${nTask}</span>` : ''}</h3>${due || leads ? `<div class="tasks">${due}${leads}</div>` : `<div class="allclear">${ico('check')}<b>Không có việc gấp</b><span>Hãy tạo đơn mới hoặc chia sẻ link giới thiệu.</span></div>`}${a.leads_total > a.leads.length ? `<button class="more" data-act="go" data-k="contacts">Xem thêm ${a.leads_total - a.leads.length} contact ${ico('arrow')}</button>` : ''}</div>`;
  // Cơ cấu doanh số: thanh xếp chồng hai phần, có nhãn giá trị và tỉ lệ
  const totalRev = net.personal_revenue + net.team_revenue, pPct = totalRev ? Math.round((net.personal_revenue / totalRev) * 100) : 0;
  const mix = `<div class="card"><h3>Cơ cấu doanh số<button class="btn sm ghost" data-act="go" data-k="team">Xem đội ${ico('arrow')}</button></h3>
    <div class="mix-t"><b>${vnd(totalRev)}</b><span>Tổng doanh số ${perM}</span></div>
    <div class="mix">${totalRev ? `<i class="p" style="flex:${net.personal_revenue}"></i><i class="t" style="flex:${net.team_revenue}"></i>` : '<i class="z"></i>'}</div>
    <div class="mix-l"><div><i class="p"></i><span>Cá nhân</span><b>${vnd(net.personal_revenue)}</b><em>${pPct}%</em></div><div><i class="t"></i><span>Đội ngũ</span><b>${vnd(net.team_revenue)}</b><em>${totalRev ? 100 - pPct : 0}%</em></div></div></div>`;
  const next = t.next_step ? `<div class="card nextc"><i>${ico('spark')}</i><div><span>Bước tiếp theo gợi ý</span><b>${esc(t.next_step.title)}</b><p>${esc(t.next_step.body)}</p></div></div>` : '';
  const rows = pr.rows.map((r, i, arr) => `<tr><td>${i === 0 || arr[i - 1].brand !== r.brand ? `<b>${esc(r.brand)}</b>` : ''}</td><td>${esc(r.family)}</td><td class="r">${r.l0}</td><td class="r">${r.l5}</td></tr>`).join('');
  const prosp = `<div class="card"><h3>Khách hàng tiềm năng theo sản phẩm
      <div class="seg sm"><button class="${S.scope === 'me' ? 'on' : ''}" data-act="scope" data-k="me">Cá nhân</button><button class="${S.scope === 'team' ? 'on' : ''}" data-act="scope" data-k="team">Cả đội</button></div></h3>
      <div style="overflow-x:auto"><table class="tbl compact"><thead><tr><th>Thương hiệu</th><th>Sản phẩm</th><th class="r">L0</th><th class="r">L5</th></tr></thead><tbody>${rows}
      <tr class="sum"><td></td><td><b>Tổng</b></td><td class="r"><b>${pr.l0}</b></td><td class="r"><b>${pr.l5}</b></td></tr></tbody></table></div><p class="mut" style="margin:10px 0 0;font-size:12px">L0: đăng ký qua landing page hoặc testsite. L5: hoàn thành học thử hoặc đánh giá năng lực.</p></div>`;
  const links = `<div class="card"><h3>Lối tắt</h3><div class="sc">${[['campaigns', 'Chiến dịch', 'megaphone'], ['resources', 'Tài nguyên', 'book'], ['ican', 'ICAN Learning', 'school'], ['me', 'Mã QR của tôi', 'qr']].map(([k, l, i]) => `<button data-act="go" data-k="${k}">${ico(i)}<span>${l}</span></button>`).join('')}</div></div>`;
  return `${hero}${kpis}${funnel}<div class="cols two-one ov">
    <div class="col">${tasks}${chart}${prosp}</div>
    <div class="col">${next}${mix}${links}</div></div>`;
}

/* ---------- Đơn hàng ---------- */
const BRANDS = [['', 'Tất cả thương hiệu'], ['icanconnect', 'ICAN'], ['hocmai', 'HOCMAI'], ['funix', 'FUNIX']];
async function vOrders() {
  const qs = (S.orderFilter ? '&status=' + S.orderFilter : '') + (S.orderBrand ? '&product_group=' + S.orderBrand : '');
  S.orders = await load('orders_' + S.orderFilter + '_' + S.orderBrand, '/orders?size=100' + qs);
  const o = S.orders, q = outbox();
  const chips = [['', 'Tất cả'], ['paid', 'Đã thanh toán'], ['deposited', 'Đã cọc'], ['cancelled', 'Đã huỷ']].map(([k, l]) => `<button class="${S.orderFilter === k ? 'on' : ''}" data-act="ofilter" data-k="${k}">${l}</button>`).join('');
  const brandSel = `<select data-act-change="obrand" class="sel">${BRANDS.map(([k, l]) => `<option value="${k}" ${S.orderBrand === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const st = (x) => pill(...(ORDER_ST[x.status] || [x.status, 'p-mut']));
  const rowsD = q.map((x) => `<tr><td>Chờ gửi</td><td class="nm"><b>${esc(x.body.customer.name)}</b><span>${esc(x.body.customer.phone)}</span></td><td></td><td>${esc(x.body.line_id)}</td><td class="r">${vnd(x.body.amount)}</td><td class="r">N/A</td><td>${pill('Chờ đồng bộ', 'p-warn')}</td><td>${fday(new Date(x.at).toISOString())}</td></tr>`).join('')
    + o.items.map((x) => `<tr class="click" data-act="order" data-id="${esc(x.id)}"><td><b>${esc(x.id)}</b></td><td class="nm"><b>${esc(x.customer.name)}</b><span>${esc(x.customer.phone)}</span></td><td><b>${esc(x.brand)}</b></td><td class="nm"><b style="font-weight:600">${esc(x.family)}</b><span>${esc(x.product_name)}</span></td><td class="r">${vnd(x.amount)}</td><td class="r">${vnd(x.commission_estimated)}</td><td>${st(x)}</td><td>${fday(x.created_at)}</td></tr>`).join('');
  const rowsM = q.map((x) => `<div class="item plain"><div class="av">${ico('wallet')}</div><div class="mid"><b>${esc(x.body.customer.name)}</b><span>Chờ đồng bộ khi có mạng</span></div><div class="end">${vnd(x.body.amount)}</div></div>`).join('')
    + o.items.map((x) => `<div class="item" data-act="order" data-id="${esc(x.id)}"><div class="av">${esc(initials(x.customer.name))}</div><div class="mid"><b>${esc(x.customer.name)}</b><span>${esc(x.brand)}: ${esc(x.family)}</span><span>${esc(x.product_name)}</span><span>${fday(x.created_at)}</span></div><div class="end">${vnd(x.amount)}<br>${st(x)}</div></div>`).join('');
  const has = q.length || o.items.length;
  return `<div class="toolbar"><div class="chips">${chips}</div>${brandSel}<div class="kv only-d" style="text-align:right;margin-left:auto"><span>Tổng doanh thu đã thanh toán</span><b>${vnd(o.revenue)}</b></div></div>
    <div class="card flush">${has ? `<table class="tbl only-d"><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Thương hiệu</th><th>Sản phẩm</th><th class="r">Giá trị</th><th class="r">Hoa hồng</th><th>Trạng thái</th><th>Ngày tạo</th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có đơn hàng. Nhấn Tạo đơn để ghi nhận đơn đầu tiên.')}</div>`;
}
function orderSheet(id) {
  const o = (S.orders && S.orders.items.find((x) => x.id === id)); if (!o) return toast('Mở tab Đơn hàng để xem chi tiết');
  const rest = o.amount - o.deposit_amount;
  return sheet(`<h2>Đơn ${esc(o.id)}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <div style="display:flex;gap:8px;align-items:center">${pill(...(ORDER_ST[o.status] || [o.status, 'p-mut']))}<span style="color:var(--mut);font-size:13px">Tạo lúc ${fmt(o.created_at)}</span></div>
    <div class="card" style="background:#fafbfd;box-shadow:none"><div class="list">
      <div class="item plain"><div class="mid kv"><span>Khách hàng</span><b>${esc(o.customer.name)}</b></div><a class="btn sm ghost" href="tel:${esc(o.customer.phone)}">${ico('phone')}${esc(o.customer.phone)}</a></div>
      <div class="item plain"><div class="mid kv"><span>Thương hiệu</span><b>${esc(o.brand)}</b></div><div class="end kv"><span>Sản phẩm</span><b>${esc(o.family)}</b></div></div>
      <div class="item plain"><div class="mid kv"><span>Chương trình hoặc gói</span><b>${esc(o.product_name)}</b></div></div>
      <div class="item plain"><div class="mid kv"><span>Giá trị đơn</span><b>${vnd(o.amount)}</b></div></div>
      ${o.order_type === 'deposit' ? `<div class="item plain"><div class="mid kv"><span>Đã cọc</span><b>${vnd(o.deposit_amount)}</b></div><div class="end kv"><span>Còn lại</span><b>${vnd(rest)}</b></div></div>${o.due_at && o.status === 'deposited' ? `<div class="item plain"><div class="mid kv"><span>Hạn hoàn thiện</span><b>${fday(o.due_at)}</b></div></div>` : ''}` : ''}
      <div class="item plain"><div class="mid kv"><span>Hoa hồng tạm tính${o.commission_rate != null ? ', tỉ lệ ' + o.commission_rate + '%' : ''}</span><b>${vnd(o.commission_estimated)}</b></div></div></div></div>
    ${o.status === 'deposited' ? `<button class="btn block" data-act="completeDeposit" data-id="${esc(o.id)}">Hoàn thiện cọc ${vnd(rest)}</button>` : ''}`);
}

/* ---------- Tạo đơn nhanh ---------- */
async function newOrder() {
  if (!S.catalog) { try { S.catalog = await load('catalog', '/catalog'); } catch (e) { return toast(e.message); } }
  const C = S.catalog;
  const brandOpts = C.families.map((f) => `<option value="${esc(f.group)}">${esc(f.brand)}</option>`).join('');
  sheet(`<h2>Tạo đơn nhanh<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <form id="of" style="display:grid;gap:14px">
      <div class="two"><div class="fld"><label>Thương hiệu</label><select id="o-brand">${brandOpts}</select></div>
      <div class="fld"><label>Sản phẩm</label><select id="o-fam"></select></div></div>
      <div class="two"><div class="fld" id="o-lwrap"><label>Chương trình</label><select name="line" id="o-line"></select></div>
      <div class="fld" id="o-vwrap"><label>Gói</label><select name="variant" id="o-var"></select></div></div>
      <div class="fld"><label>Giá trị đơn (VND)</label><input name="amount" id="o-amt" inputmode="numeric" required placeholder="0"></div>
      <div class="seg full" id="o-type"><button type="button" class="on" data-v="full">Thanh toán đủ</button><button type="button" data-v="deposit">Đặt cọc</button></div>
      <div class="fld hide" id="o-dwrap"><label>Tiền cọc (VND)</label><input name="deposit" id="o-dep" inputmode="numeric" placeholder="0"></div>
      <div class="two"><div class="fld"><label>Tên khách *</label><input name="cname" required autocomplete="off"></div><div class="fld"><label>SĐT khách *</label><input name="cphone" type="tel" required autocomplete="off"></div></div>
      <div class="two"><div class="fld"><label>Email (không bắt buộc)</label><input name="cemail" type="email"></div><div class="fld"><label>Voucher</label><input name="voucher"></div></div>
      <div class="est" id="o-est"></div><div class="err" id="o-err"></div>
      <button class="btn block" id="o-go">Tạo đơn</button>
      <p style="margin:0;font-size:12px;color:var(--mut);text-align:center">Chế độ giả lập: đơn được ghi nhận ngay, chưa đối soát với CRM. Khi mất mạng, đơn được lưu trên máy và tự gửi lại.</p></form>`);
  let type = 'full';
  const line = () => C.lines.find((l) => l.id === $('#o-line').value);
  const fillFam = () => { const f = C.families.find((x) => x.group === $('#o-brand').value); $('#o-fam').innerHTML = f.products.map((p) => `<option>${esc(p)}</option>`).join(''); fillLines(); };
  const fillLines = () => {
    const ls = C.lines.filter((l) => l.group === $('#o-brand').value && l.family === $('#o-fam').value);
    $('#o-line').innerHTML = ls.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
    $('#o-lwrap').classList.toggle('hide', ls.length < 2); fillVar();
  };
  const fillVar = () => { const l = line(); $('#o-vwrap').classList.toggle('hide', !l.variants.length); $('#o-var').innerHTML = l.variants.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} ${vnd(x.price)}</option>`).join(''); price(); };
  const price = () => { const l = line(); const v = l.variants.find((x) => x.id === $('#o-var').value); $('#o-amt').value = v ? v.price : ''; est(); };
  const est = () => {
    const l = line(); const amt = +String($('#o-amt').value).replace(/\D/g, '') || 0; const box = $('#o-est');
    box.textContent = l.rate == null ? 'Dòng sản phẩm này chưa có hệ số hoa hồng (N/A).' : `Hoa hồng tạm tính: ${vnd((amt * l.rate) / 100)} (tỉ lệ ${l.rate}%)`;
    box.style.background = l.rate == null ? 'var(--warn5)' : ''; box.style.color = l.rate == null ? 'var(--warn)' : '';
  };
  $('#o-brand').onchange = fillFam; $('#o-fam').onchange = fillLines; $('#o-line').onchange = fillVar; $('#o-var').onchange = price; $('#o-amt').oninput = est;
  $('#o-type').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.v; [...$('#o-type').children].forEach((x) => x.classList.toggle('on', x === b)); $('#o-dwrap').classList.toggle('hide', type !== 'deposit'); };
  fillFam();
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
  const medal = (r) => r.rank <= 3 ? `rk rk${r.rank}` : 'rk';
  const list = (arr, val) => arr.map((r) => `<div class="item plain rkrow ${r.id === me.id ? 'mine' : ''}"><div class="${medal(r)}">${r.rank}</div><div class="mid"><b>${esc(r.name)}${r.id === me.id ? ' (bạn)' : ''}</b><span>${esc(r.province || '')}${r.code ? ', ' + esc(r.code) : ''}</span></div><div class="end">${val(r)}</div></div>`).join('');
  const per = d.period.month ? `tháng ${d.period.month.slice(5)}/${d.period.month.slice(0, 4)}` : 'kỳ đã chọn';
  const seg = `<div class="toolbar"><div class="seg"><button class="${S.rankTab === 'sales' ? 'on' : ''}" data-act="ranktab" data-k="sales">${ico('cash')}Tuyển sinh</button><button class="${S.rankTab === 'recruit' ? 'on' : ''}" data-act="ranktab" data-k="recruit">${ico('users')}Tuyển dụng</button></div><span class="mut" style="font-size:13px">Số liệu ${per}</span></div>`;
  if (S.rankTab === 'recruit') {
    const top = d.top_recruit || [];
    const podium = top.slice(0, 3).length ? `<div class="podium">${[1, 0, 2].map((i) => top[i] ? `<div class="pd p${i + 1}"><div class="pd-av">${esc(initials(top[i].name))}</div><b>${esc(top[i].name)}</b><span>${top[i].recruits} đại sứ mới</span><div class="pd-bar">${i + 1}</div></div>` : '<div></div>').join('')}</div>` : '';
    return seg + `<div class="kpis">${kpi('Hạng tuyển dụng', m.recruit_rank ? '#' + m.recruit_rank : 'Chưa có', 'Trong ' + per, 'trophy', 'o')}${kpi('Đại sứ bạn tuyển mới', String(m.recruits || 0), per, 'user', 'v')}${kpi('Thành viên trực tiếp', String(m.team_size || 0), 'Tổng cấp N-1 của bạn', 'users')}${kpi('Đại sứ mới toàn hệ thống', String(d.recruits_total || 0), `${d.recruit_participants || 0} đại sứ có tuyển dụng`, 'check', 'g')}</div>
      <div class="cols one-one"><div class="card"><h3>Top 10 tuyển dụng<small>Số đại sứ mới mở mã</small></h3>${top.length ? `<div class="list">${list(top, (r) => `${r.recruits} đại sứ<br><small class="mut" style="font-weight:500">Đội ${r.team_size}</small>`)}</div>` : empty('Chưa có đại sứ mới trong kỳ')}</div>
      <div class="card"><h3>Bục vinh danh tuyển dụng</h3>${podium || empty('Chưa có dữ liệu')}<p class="mut" style="font-size:12px;margin:12px 0 0">Xếp hạng theo số đại sứ mới mở mã trong tháng mà bạn là người giới thiệu trực tiếp. Bằng nhau thì xét tổng thành viên trực tiếp.</p>
        <button class="btn ghost block" data-act="invite" style="margin-top:12px">${ico('share')}Chia sẻ link tuyển dụng</button></div></div>`;
  }
  const grp = BR_ORDER.filter((g) => d.by_group[g]).map((g) => `<div class="card"><h3><span class="bchip ${BR[g].c}">${BR[g].n}</span><small>Top 3 doanh thu</small></h3><div class="list">${list(d.by_group[g], (r) => vnd(r.revenue))}</div></div>`).join('');
  return seg + `<div class="kpis">${kpi('Thứ hạng doanh thu', m.revenue_rank ? '#' + m.revenue_rank : 'Chưa có', 'Trong ' + per, 'trophy', 'o')}${kpi('Doanh thu của bạn', vnd(m.revenue), per, 'chart')}${kpi('Học viên của bạn', String(m.students || 0), m.students_rank ? 'Hạng ' + m.students_rank : 'Chưa xếp hạng', 'users', 'v')}${kpi('Đại sứ có doanh số', String(d.participants), per, 'check', 'g')}</div>
    <div class="cols one-one"><div class="card"><h3>Top 10 doanh thu</h3>${d.top_revenue.length ? `<div class="list">${list(d.top_revenue, (r) => vnd(r.revenue))}</div>` : empty('Chưa có đơn thanh toán trong kỳ')}</div>
    <div class="card"><h3>Top 10 số học viên</h3>${d.top_students.length ? `<div class="list">${list(d.top_students, (r) => r.students + ' học viên')}</div>` : empty('Chưa có dữ liệu')}</div></div>
    ${grp ? `<div class="cols three">${grp}</div>` : ''}`;
}

/* ---------- Contact: khách hàng tiềm năng và tuyển dụng ---------- */
async function vContacts() {
  const seg = `<div class="seg"><button class="${S.cTab === 'cust' ? 'on' : ''}" data-act="ctab" data-k="cust">Khách hàng tiềm năng</button><button class="${S.cTab === 'rec' ? 'on' : ''}" data-act="ctab" data-k="rec">Tuyển dụng đại sứ</button></div>`;
  return S.cTab === 'cust' ? await vProspects(seg) : await vRecruit(seg);
}
async function vProspects(seg) {
  S.prospects = await load('prospects', '/prospects'); const c = S.prospects;
  const lv = (x) => x.level >= 6 ? pill('L6 Đã mua', 'p-ok') : `<select data-act-change="plevel" data-id="${esc(x.id)}" class="sel">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${x.level === n ? 'selected' : ''}>L${n} ${esc(c.levels[n])}</option>`).join('')}</select>`;
  const rowsD = c.items.map((x) => `<tr><td class="nm"><b>${esc(x.name)}</b><span>${esc(x.phone || x.email || '')}</span></td><td><b>${esc(x.brand)}</b></td><td>${esc(x.family)}</td><td>${esc(x.source)}</td><td>${lv(x)} ${x.duplicate ? pill('Trùng', 'p-warn') : ''}</td><td>${fday(x.created_at)}</td><td class="r">${x.phone ? `<a class="btn sm line" href="tel:${esc(x.phone)}">${ico('phone')}Gọi</a>` : ''}</td></tr>`).join('');
  const rowsM = c.items.map((x) => `<div class="item plain"><div class="av">${esc(initials(x.name))}</div><div class="mid"><b>${esc(x.name)}</b><span>${esc(x.brand)}: ${esc(x.family)}</span><span>${esc(x.source)}, ${fday(x.created_at)}</span><span style="margin-top:6px">${lv(x)}</span></div>${x.phone ? `<a class="icon-btn" href="tel:${esc(x.phone)}" aria-label="Gọi">${ico('phone')}</a>` : ''}</div>`).join('');
  return `<div class="toolbar">${seg}<button class="btn" data-act="addProspect">${ico('plus')}Thêm khách hàng</button></div>
    <div class="card flush">${c.items.length ? `<table class="tbl only-d"><thead><tr><th>Khách hàng</th><th>Thương hiệu</th><th>Sản phẩm</th><th>Nguồn</th><th>Cấp độ</th><th>Ngày đăng ký</th><th></th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có khách hàng tiềm năng. Người đăng ký qua landing page hoặc testsite theo link của bạn sẽ hiện ở đây.')}</div>`;
}
async function vRecruit(seg) {
  S.contacts = await load('contacts', '/contacts'); const c = S.contacts;
  const lv = (x) => [0, 1, 2, 3].map((n) => `<option value="${n}" ${x.level === n ? 'selected' : ''}>L${n} ${LVN[n]}</option>`).join('');
  const sel = (x) => x.registered ? pill('Đã đăng ký mã', 'p-ok') : `<select data-act-change="clevel" data-id="${esc(x.id)}" class="sel">${lv(x)}</select>`;
  const left = (x) => x.registered ? '' : pill('Còn ' + x.days_left + ' ngày', x.days_left <= 7 ? 'p-bad' : 'p-info');
  const rowsD = c.items.map((x) => `<tr><td class="nm"><b>${esc(x.name)}</b><span>${esc(x.email || '')}</span></td><td>${esc(x.phone || '')}</td><td>${sel(x)}</td><td>${left(x)} ${x.duplicate ? pill('Trùng', 'p-warn') : ''}</td><td>${fday(x.created_at)}</td><td class="r">${x.phone ? `<a class="btn sm line" href="tel:${esc(x.phone)}">${ico('phone')}Gọi</a>` : ''}</td></tr>`).join('');
  const rowsM = c.items.map((x) => `<div class="item plain"><div class="av">${esc(initials(x.name))}</div><div class="mid"><b>${esc(x.name)}</b><span>${x.registered ? 'Đã đăng ký mã' : x.age_days + ' ngày kể từ khi nhận'}</span>${x.registered ? '' : `<span style="margin-top:6px">${sel(x)}</span>`}</div><div class="end">${left(x)}</div>${x.phone ? `<a class="icon-btn" href="tel:${esc(x.phone)}" aria-label="Gọi">${ico('phone')}</a>` : ''}</div>`).join('');
  return `<div class="toolbar">${seg}<button class="btn" data-act="addContact">${ico('plus')}Thêm contact</button></div>
    <div class="card flush">${c.items.length ? `<table class="tbl only-d"><thead><tr><th>Họ tên</th><th>Số điện thoại</th><th>Giai đoạn</th><th>Thời hạn giữ lead</th><th>Ngày nhận</th><th></th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Chưa có contact. Người điền landing page tuyển dụng qua link của bạn sẽ hiện ở đây.')}</div>`;
}
async function addProspect() {
  if (!S.catalog) { try { S.catalog = await load('catalog', '/catalog'); } catch (e) { return toast(e.message); } }
  const opts = S.catalog.families.map((f) => `<optgroup label="${esc(f.brand)}">${f.products.map((p) => `<option>${esc(p)}</option>`).join('')}</optgroup>`).join('');
  sheet(`<h2>Thêm khách hàng tiềm năng<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><form id="pf2" style="display:grid;gap:14px">
    <div class="fld"><label>Họ tên *</label><input name="name" required></div><div class="two"><div class="fld"><label>Số điện thoại</label><input name="phone" type="tel"></div><div class="fld"><label>Email</label><input name="email" type="email"></div></div>
    <div class="fld"><label>Sản phẩm quan tâm</label><select name="family">${opts}</select></div>
    <div class="err" id="pe2"></div><button class="btn block">Lưu khách hàng</button></form>`);
  $('#pf2').onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/prospects', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast(r.duplicate ? 'Đã lưu, khách này bị trùng' : 'Đã thêm khách hàng'); S.prospects = null; refresh(); } catch (er) { $('#pe2').textContent = er.message; } };
}
function addContact() {
  sheet(`<h2>Thêm contact tuyển dụng<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><form id="cf" style="display:grid;gap:14px">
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
  const li = (k, t, sub, icon) => `<div class="item" data-act="go" data-k="${k}"><div class="av">${ico(icon)}</div><div class="mid"><b>${t}</b><span>${sub}</span></div></div>`;
  return `<div class="cols one-one"><div class="col">
      <div class="card prof"><div class="prof-top"><button class="prof-av" data-act="avatarPick" aria-label="Đổi ảnh đại diện">${avatar(me, 'xl')}<span class="cam">${ico('camera')}</span></button>
          <div class="t"><b>${esc(me.name)}</b>${idLines(me)}<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${stPill(me.status_layer)}${pill(me.province || 'Chưa có tỉnh thành', 'p-mut')}</div></div></div>
        <div class="prof-rows"><div><span>${ico('phone')}Số điện thoại</span><b>${esc(me.phone || 'Chưa cập nhật')}</b></div><div><span>${ico('mail')}Email</span><b>${esc(me.email || 'Chưa cập nhật')}</b></div></div>
        <div class="two"><button class="btn ghost" data-act="profile">${ico('edit')}Sửa thông tin</button><button class="btn line" data-act="avatarPick">${ico('camera')}Đổi ảnh đại diện</button></div>
        <input type="file" id="av-file" accept="image/png,image/jpeg,image/webp" hidden></div>
      <div class="card"><h3>Mã QR và link của tôi</h3><div class="seg full"><button class="${S.qrTab === 'sell' ? 'on' : ''}" data-act="qrtab" data-k="sell">Bán hàng</button><button class="${S.qrTab === 'recruit' ? 'on' : ''}" data-act="qrtab" data-k="recruit">Tuyển dụng</button></div>
        <div class="qr"><img alt="Mã QR" src="/api/agent/qr.svg?t=${S.qrTab === 'sell' ? 'sell' : 'recruit'}&v=${esc(me.code)}"><div class="linkbox"><input readonly value="${esc(link)}" onclick="this.select()"></div>
        <div class="two" style="width:100%"><button class="btn ghost" data-act="copyText" data-text="${esc(link)}">${ico('copy')}Sao chép</button><button class="btn" data-act="share" data-text="${esc(link)}">${ico('share')}Chia sẻ</button></div></div></div>
      <div class="card"><div class="list"><div class="item" data-act="goal"><div class="av">${ico('chart')}</div><div class="mid"><b>Mục tiêu hoa hồng tháng</b><span>${vnd(S.today.goal.target)}</span></div></div><div class="item" data-act="pw"><div class="av">${ico('user')}</div><div class="mid"><b>Đổi mật khẩu</b></div></div><div class="item" data-act="logout"><div class="av" style="background:var(--bad5);color:var(--bad)">${ico('logout')}</div><div class="mid"><b style="color:var(--bad)">Đăng xuất</b></div></div></div></div></div>
    <div class="col"><div class="card"><h3>Chiến dịch và tài nguyên</h3><div class="list">${li('campaigns', 'Chiến dịch', 'Sản phẩm, chính sách, tài liệu từng chiến dịch', 'megaphone')}${li('rates', 'Bảng hoa hồng theo sản phẩm', '%DSC cố định, hệ số và %DSC tháng hiện tại', 'percent')}${li('resources', 'Tài nguyên nội dung', 'Hình ảnh, bài viết, tài liệu bán hàng', 'book')}${li('notices', 'Thông báo từ Galaxy Education', 'Tin mới và thay đổi chính sách', 'bell')}${li('ican', 'ICAN Learning Platform', 'Tạo tài khoản học, kho tài khoản, thông tin học tập', 'school')}</div></div>
      <div class="card"><h3>Kịch bản tư vấn</h3>${scripts || empty('Chưa có kịch bản')}</div></div></div>`;
}

/* ---------- Chiến dịch ---------- */
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const cStart = (c) => c.date_start || c.start_date, cEnd = (c) => c.date_end || c.end_date;
const period = (c) => (cStart(c) || cEnd(c) ? `${dmy(cStart(c)) || '...'} đến ${dmy(cEnd(c)) || '...'}` : 'Đang diễn ra');
const rateTxt = (r) => (r == null || r === '' ? 'N/A' : /^\d+(\.\d+)?$/.test(String(r)) ? r + '%' : String(r));
const CAMP_ST = { active: ['Đang chạy', 'p-ok'], upcoming: ['Sắp diễn ra', 'p-info'], ended: ['Đã kết thúc', 'p-mut'], paused: ['Tạm dừng', 'p-warn'] };
const todayVN = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
// Trạng thái hiển thị: chiến dịch quá ngày kết thúc coi như đã kết thúc dù admin chưa đổi trạng thái
const campState = (c) => (c.status === 'active' && cEnd(c) && String(cEnd(c)).slice(0, 10) < todayVN() ? 'ended' : c.status === 'active' && cStart(c) && String(cStart(c)).slice(0, 10) > todayVN() ? 'upcoming' : c.status);
const live = (c) => ['active', 'upcoming'].includes(campState(c));
const brandLogo = (b, cls = '') => (BR[b] && BR[b].logo ? `<img class="blogo ${cls}" src="${BR[b].logo}" alt="${esc(BR[b].n)}">` : '');
const campCard = (c) => `<div class="card gcard click camp" data-act="campaign" data-id="${esc(c.id)}">
    <div class="gh">${c.logo_badge ? `<span class="badge-s ${BR[c.brand] ? BR[c.brand].c : ''}">${esc(c.logo_badge)}</span>` : ''}${pill(...(CAMP_ST[campState(c)] || [c.status, 'p-mut']))}</div>
    <h3 style="margin:10px 0 4px;font-size:16px">${esc(String(c.name).replace(/^\[[^\]]+\]\s*/, ''))}</h3><p class="mut" style="margin:0">${esc(c.product_name || c.product || '')}</p>
    <div class="cmeta"><div><span>Thời gian</span><b>${esc(period(c))}</b></div><div><span>Hoa hồng</span><b class="hl">${esc(rateTxt(c.commission_rate))}</b></div></div></div>`;
async function vCampaigns() {
  S.camp = await load('campaigns', '/campaigns'); const list = S.camp;
  const tiles = BR_ORDER.map((b) => { const ls = list.filter((c) => c.brand === b); const n = ls.filter(live).length;
    return `<button class="btile ${BR[b].c}" data-act="brandCamp" data-k="${b}"><div class="bt-logo">${brandLogo(b)}</div><div class="bt-txt"><b>${BR[b].n}</b><span>${n ? n + ' chiến dịch đang diễn ra' : 'Chưa có chiến dịch'}</span></div>${n ? `<span class="bt-n">${n}</span>` : ''}</button>`; }).join('');
  const prog = list.filter((c) => c.brand === 'program');
  const progCards = prog.map((c) => `<button class="pcard ${c.id.includes('elite') ? 'elite' : c.id.includes('summit') ? 'summit' : ''}" data-act="campaign" data-id="${esc(c.id)}"><div class="pc-ic">${ico(c.id.includes('elite') ? 'trophy' : 'school')}</div><div class="pc-t"><b>${esc(c.name)}</b><span>${esc(c.product_name || c.description || '')}</span></div><span class="pc-go">${ico(c.external_url ? 'ext' : 'back')}</span></button>`).join('');
  const running = BR_ORDER.flatMap((b) => list.filter((c) => c.brand === b && live(c)));
  return `<div class="sec-h"><h2>Chiến dịch theo thương hiệu</h2><p>Chọn thương hiệu để xem chiến dịch đang diễn ra</p></div><div class="btiles">${tiles}</div>
    ${prog.length ? `<div class="sec-h"><h2>Chương trình chung</h2><p>Sự kiện và thi đua dành cho toàn bộ đại sứ</p></div><div class="pcards">${progCards}</div>` : ''}
    <div class="sec-h"><h2>Đang diễn ra</h2><p>${running.length} chiến dịch của 3 thương hiệu</p></div>${running.length ? `<div class="gal">${running.map(campCard).join('')}</div>` : `<div class="card">${empty('Hiện chưa có chiến dịch nào diễn ra')}</div>`}`;
}
function brandCampSheet(b) {
  const ls = (S.camp || []).filter((c) => c.brand === b); const on = ls.filter(live);
  if (!on.length) return sheet(`<div class="nocamp ${BR[b].c}"><button class="x" data-act="close" aria-label="Đóng">✕</button><div class="nc-logo">${brandLogo(b)}</div><div class="nc-ic">${ico('megaphone')}</div><h2>Hiện chưa có chiến dịch nào diễn ra</h2><p>${esc(BR[b].n)} chưa có chiến dịch đang chạy. Galaxy Education sẽ thông báo ngay khi có chiến dịch mới, bạn vẫn có thể bán hàng theo bảng hoa hồng hiện hành.</p>
    <div class="two"><button class="btn line" data-act="close">Đóng</button><button class="btn" data-act="go" data-k="rates">${ico('percent')}Xem bảng hoa hồng</button></div></div>`);
  sheet(`<h2><span style="display:flex;align-items:center;gap:10px">${brandLogo(b, 'sm')}Chiến dịch ${esc(BR[b].n)}</span><button class="x" data-act="close" aria-label="Đóng">✕</button></h2><div class="list">${on.map((c) => `<div class="item" data-act="campaign" data-id="${esc(c.id)}"><div class="av ${BR[b].c}">${ico('megaphone')}</div><div class="mid"><b>${esc(String(c.name).replace(/^\[[^\]]+\]\s*/, ''))}</b><span>${esc(period(c))}</span></div><div class="end">${pill(rateTxt(c.commission_rate), 'p-ok')}</div></div>`).join('')}</div>`);
}
function campaignSheet(id) {
  const c = (S.camp || []).find((x) => x.id === id); if (!c) return;
  if (c.external_url) { window.open(c.external_url, '_blank', 'noopener'); return; }
  const row = (l, v) => (v ? `<div class="item plain"><div class="mid kv"><span>${l}</span><b style="font-weight:600">${esc(v)}</b></div></div>` : '');
  const code = c.gift_code || c.partner_code || ''; const me = S.today.me;
  sheet(`<h2>${esc(c.name)}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <div style="display:flex;gap:8px;align-items:center">${pill(...(CAMP_ST[campState(c)] || [c.status, 'p-mut']))}<span class="mut">${esc(period(c))}</span></div>
    ${c.description ? `<p style="margin:0;color:var(--ink2);font-size:14px">${esc(plain(c.description))}</p>` : ''}
    <div class="card" style="background:#fafbfd;box-shadow:none"><div class="list">${row('Sản phẩm', c.product_name || c.product)}${row('Đối tượng', c.target_audience)}${row('Hình thức học', c.study_format || c.learning_format)}${row('Khu vực', c.region)}${row('Tỉ lệ hoa hồng', c.commission_rate == null || c.commission_rate === '' ? '' : rateTxt(c.commission_rate))}${row(c.brand === 'program' ? 'Thưởng Quý' : 'Thưởng theo số đơn', c.commission_bonus)}${row(c.brand === 'program' ? 'Thưởng Kỳ' : 'Thưởng xếp hạng', c.rank_bonus)}${code ? row('Mã chiến dịch', code) : ''}</div></div>
    ${c.brand === 'program' ? `<button class="btn ghost block" data-act="go" data-k="rank">${ico('trophy')}Xem bảng xếp hạng</button>` : ''}
    ${c.link_template ? `<div class="fld"><label>Link chiến dịch</label><div class="linkbox"><input readonly value="${esc(c.link_template)}" onclick="this.select()"></div></div><div class="two"><button class="btn ghost" data-act="copyText" data-text="${esc(c.link_template)}">${ico('copy')}Sao chép link</button><button class="btn" data-act="share" data-text="${esc(c.link_template)}">${ico('share')}Chia sẻ</button></div>` : ''}
    ${c.brand !== 'program' ? `<p class="mut" style="margin:0;font-size:12px">Mã Đại sứ của bạn: ${esc(me.code)}. Hãy nhập mã này khi khách đăng ký để đơn được ghi nhận.</p>` : ''}`);
}

/* ---------- Tài nguyên nội dung ---------- */
const CAT = { article: 'Bài viết', social_post: 'Bài đăng mạng xã hội', video: 'Video', image: 'Hình ảnh', document: 'Tài liệu', other: 'Khác' };
const TARGET = { student: 'Học sinh', worker: 'Người đi làm', parent: 'Phụ huynh', teacher: 'Thầy cô', all: 'Mọi đối tượng' };
const plain = (h) => { const d = new DOMParser().parseFromString(String(h || ''), 'text/html'); d.querySelectorAll('p,li,br,h1,h2,h3').forEach((n) => n.append('\n')); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); };
async function vResources() {
  S.contents = await load('contents', '/contents'); if (!S.camp) { try { S.camp = await load('campaigns', '/campaigns'); } catch { S.camp = []; } }
  const cn = Object.fromEntries((S.camp || []).map((c) => [c.id, String(c.name).replace(/^\[[^\]]+\]\s*/, '')]));
  const all = S.contents, adm = all.filter((x) => x.section !== 'recruit'), rec = all.filter((x) => x.section === 'recruit');
  const secs = `<div class="restabs"><button class="${S.resSec === 'admission' ? 'on' : ''}" data-act="ressec" data-k="admission"><i>${ico('book')}</i><span><b>Tuyển sinh</b><small>${adm.length} nội dung cho HOCMAI, ICAN, FUNiX</small></span></button><button class="${S.resSec === 'recruit' ? 'on' : ''}" data-act="ressec" data-k="recruit"><i>${ico('users')}</i><span><b>Tuyển dụng</b><small>${rec.length} nội dung mời làm đại sứ</small></span></button></div>`;
  let list = S.resSec === 'recruit' ? rec : adm.filter((x) => !S.resBrand || x.brand === S.resBrand);
  const brands = S.resSec === 'recruit' ? '' : `<div class="bseg"><button class="${!S.resBrand ? 'on' : ''} b-pg" data-act="resbrand" data-k=""><span>Tất cả thương hiệu</span><em>${adm.length}</em></button>${BR_ORDER.map((b) => `<button class="${S.resBrand === b ? 'on' : ''} ${BR[b].c}" data-act="resbrand" data-k="${b}">${brandLogo(b, 'xs')}<span>${BR[b].n}</span><em>${adm.filter((x) => x.brand === b).length}</em></button>`).join('')}</div>`;
  const cats = [['', 'Tất cả'], ...Object.entries(CAT).filter(([k]) => list.some((x) => x.category === k))].map(([k, l]) => `<button class="${S.resCat === k ? 'on' : ''}" data-act="rescat" data-k="${k}">${l}</button>`).join('');
  list = list.filter((x) => !S.resCat || x.category === S.resCat);
  const card = (x) => { const txt = plain(x.content_html); return `<article class="card rcard">
    ${x.image_url ? `<img class="gimg" src="${esc(x.image_url)}" alt="" loading="lazy">` : `<div class="rc-cover ${S.resSec === 'recruit' ? 'b-pg' : BR[x.brand] ? BR[x.brand].c : ''}">${ico(x.category === 'video' ? 'play' : x.category === 'image' ? 'image' : x.category === 'social_post' ? 'share' : 'book')}<span>${esc(CAT[x.category] || x.category)}</span></div>`}
    <div class="gh">${x.target ? pill(TARGET[x.target] || x.target, 'p-mut') : ''}${cn[x.campaign_id] ? `<span class="mut" style="font-size:12px">${esc(cn[x.campaign_id])}</span>` : ''}</div>
    <h3>${esc(x.title)}</h3><p class="gtxt">${esc(txt.length > 200 ? txt.slice(0, 200) + '...' : txt)}</p>
    <div class="two"><button class="btn sm ghost" data-act="copyContent" data-id="${esc(x.id)}">${ico('copy')}Sao chép</button><button class="btn sm" data-act="shareContent" data-id="${esc(x.id)}">${ico('share')}Chia sẻ</button></div></article>`; };
  // Tuyển sinh: mỗi thương hiệu một dòng (HOCMAI, ICAN, FUNiX), có logo và số nội dung
  const body = S.resSec === 'recruit' ? (list.length ? `<div class="gal">${list.map(card).join('')}</div>` : `<div class="card">${empty('Chưa có nội dung tuyển dụng')}</div>`)
    : BR_ORDER.filter((b) => !S.resBrand || S.resBrand === b).map((b) => { const ls = list.filter((x) => x.brand === b);
      return `<section class="bsec ${BR[b].c}"><div class="bsec-h">${brandLogo(b, 'sm')}<b>${BR[b].n}</b><span>${ls.length} nội dung</span></div>${ls.length ? `<div class="gal">${ls.map(card).join('')}</div>` : `<div class="bsec-empty">Chưa có nội dung ${BR[b].n}${S.resCat ? ' thuộc loại này' : ''}</div>`}</section>`; }).join('');
  return `${secs}${brands}${cats.includes('</button><button') ? `<div class="chips">${cats}</div>` : ''}${body}`;
}
const contentText = (id) => { const x = (S.contents || []).find((c) => c.id === id); if (!x) return ''; const me = S.today.me; const rec = x.section === 'recruit'; return `${x.title}\n\n${plain(x.content_html)}\n\n${rec ? 'Đăng ký làm Đại sứ qua link của mình' : 'Đăng ký qua link của mình'}: ${rec ? me.recruit_link : me.affiliate_link}\nMã Đại sứ: ${me.code}`; };

/* ---------- Thông báo từ Galaxy Education ---------- */
const NGROUP = { broadcast: 'galaxy', order_due: 'order', first_sale: 'order', downline_joined: 'team', team_builder: 'team', agent: 'team', new_agent: 'team', welcome: 'galaxy', new_lead_l0: 'cust', new_prospect: 'cust', contact: 'cust', contact_stale: 'cust', contact_expiring: 'cust', contact_expired: 'cust' };
const NFILTER = [['', 'Tất cả'], ['unread', 'Chưa đọc'], ['galaxy', 'Từ Galaxy'], ['order', 'Đơn hàng'], ['team', 'Đội nhóm'], ['cust', 'Khách hàng và contact']];
async function vNotices() {
  const list = await load('notifs', '/notifications'); S.notices = list;
  const shown = list.filter((n) => !S.noticeFilter || (S.noticeFilter === 'unread' ? !n.read : (NGROUP[n.type] || 'galaxy') === S.noticeFilter));
  const unread = list.filter((n) => !n.read).length;
  const chips = NFILTER.map(([k, l]) => `<button class="${S.noticeFilter === k ? 'on' : ''}" data-act="nfilter" data-k="${k}">${l}${k === 'unread' && unread ? ` (${unread})` : ''}</button>`).join('');
  return `<div class="toolbar"><div class="chips">${chips}</div><button class="btn line" data-act="readAll" ${unread ? '' : 'disabled'}>${ico('check')}Đánh dấu đã đọc tất cả</button></div>
    <div class="card">${shown.length ? `<div class="list">${shown.map((n) => `<div class="item nt2 ${n.read ? '' : 'unread'}" data-act="readOne" data-id="${esc(n.id)}"><div class="av">${ico(NGROUP[n.type] === 'order' ? 'wallet' : NGROUP[n.type] === 'team' ? 'users' : NGROUP[n.type] === 'cust' ? 'contact' : 'bell')}</div><div class="mid"><b>${esc(n.title)}</b><span style="color:var(--ink2);font-size:13px">${esc(n.body)}</span><span>${fmt(n.created_at)}</span></div>
      <div class="end nt-act">${n.read ? '' : pill('Mới', 'p-info')}<button class="btn sm line" data-act="${n.read ? 'unreadOne' : 'readOne'}" data-id="${esc(n.id)}">${n.read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}</button></div></div>`).join('')}</div>` : empty(S.noticeFilter === 'unread' ? 'Bạn đã đọc hết thông báo' : 'Chưa có thông báo')}</div>`;
}
async function markNotif(ids, read) {
  try { await api(read ? '/notifications/read' : '/notifications/unread', { method: 'POST', body: ids ? { ids } : {} }); } catch (e) { return toast(e.message); }
  (S.notices || []).forEach((n) => { if (!ids || ids.includes(n.id)) n.read = read; }); cset('notifs', S.notices);
  S.today.notifications.unread = (S.notices || []).filter((n) => !n.read).length; shell();
}

/* ---------- Bảng hoa hồng ---------- */
async function vRates() {
  S.catalog = S.catalog || await load('catalog', '/catalog'); const C = S.catalog;
  const m = C.period ? `${C.period.slice(5)}/${C.period.slice(0, 4)}` : 'hiện tại';
  const base = C.base_rate != null ? C.base_rate + '%' : 'N/A';
  const famOf = Object.fromEntries((C.families || []).flatMap((f) => f.products.map((p) => [f.group + p, p])));
  const rows = BR_ORDER.filter((g) => C.lines.some((l) => l.group === g)).map((g) => `<tr class="grp"><td colspan="5"><span class="bchip ${BR[g].c}">${BR[g].n}</span></td></tr>` + C.lines.filter((l) => l.group === g).map((l) => `<tr><td class="nm"><b>${esc(l.name)}</b><span>${esc(famOf[g + l.family] || l.family || '')}</span></td><td class="r">${base}</td><td class="r">${l.coef == null ? '<span class="mut">N/A</span>' : String(l.coef).replace('.', ',')}</td><td class="r hlc">${l.rate == null ? '<span class="na">N/A</span>' : `<b>${l.rate}%</b>`}</td></tr>`).join('')).join('');
  const cardsM = BR_ORDER.filter((g) => C.lines.some((l) => l.group === g)).map((g) => `<div class="card"><h3><span class="bchip ${BR[g].c}">${BR[g].n}</span></h3><div class="list">${C.lines.filter((l) => l.group === g).map((l) => `<div class="item plain"><div class="mid"><b>${esc(l.name)}</b><span>Cố định ${base}, hệ số ${l.coef == null ? 'N/A' : String(l.coef).replace('.', ',')}</span></div><div class="end"><span class="ratebig ${l.rate == null ? 'na' : ''}">${l.rate == null ? 'N/A' : l.rate + '%'}</span></div></div>`).join('')}</div></div>`).join('');
  return `<div class="rate-hero"><div><span>%DSC cố định</span><b>${base}</b></div><div class="op">×</div><div><span>Hệ số tháng ${m}</span><b>theo sản phẩm</b></div><div class="op">=</div><div class="on"><span>%DSC tháng ${m}</span><b>Hoa hồng thực nhận</b></div></div>
    <p class="mut" style="margin:0;font-size:13px">Hoa hồng của mỗi đơn bằng giá trị đơn nhân với %DSC tháng hiện tại của sản phẩm (đã làm tròn theo bảng). Số liệu tạm tính, đối soát vào cuối kỳ. Sản phẩm N/A chưa có hệ số.</p>
    <div class="card flush only-d"><table class="tbl rtbl"><thead><tr><th>Sản phẩm</th><th class="r">%DSC cố định</th><th class="r">Hệ số tháng ${m}</th><th class="r hlc">%DSC tháng ${m}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="only-m" style="display:grid;gap:16px;grid-template-columns:minmax(0,1fr)">${cardsM}</div>`;
}

/* ---------- ICAN Learning Platform ---------- */
const PROVINCES = ['An Giang', 'Bà Rịa - Vũng Tàu', 'Bắc Giang', 'Bắc Kạn', 'Bạc Liêu', 'Bắc Ninh', 'Bến Tre', 'Bình Định', 'Bình Dương', 'Bình Phước', 'Bình Thuận', 'Cà Mau', 'Cần Thơ', 'Cao Bằng', 'Đà Nẵng', 'Đắk Lắk', 'Đắk Nông', 'Điện Biên', 'Đồng Nai', 'Đồng Tháp', 'Gia Lai', 'Hà Giang', 'Hà Nam', 'Hà Nội', 'Hà Tĩnh', 'Hải Dương', 'Hải Phòng', 'Hậu Giang', 'Hòa Bình', 'Hưng Yên', 'Khánh Hòa', 'Kiên Giang', 'Kon Tum', 'Lai Châu', 'Lâm Đồng', 'Lạng Sơn', 'Lào Cai', 'Long An', 'Nam Định', 'Nghệ An', 'Ninh Bình', 'Ninh Thuận', 'Phú Thọ', 'Phú Yên', 'Quảng Bình', 'Quảng Nam', 'Quảng Ngãi', 'Quảng Ninh', 'Quảng Trị', 'Sóc Trăng', 'Sơn La', 'Tây Ninh', 'Thái Bình', 'Thái Nguyên', 'Thanh Hóa', 'Thừa Thiên Huế', 'Tiền Giang', 'TP. Hồ Chí Minh', 'Trà Vinh', 'Tuyên Quang', 'Vĩnh Long', 'Vĩnh Phúc', 'Yên Bái'];
const ICAN_ST = { pending_sync: ['Chờ đồng bộ', 'p-warn'], active: ['Đang hoạt động', 'p-ok'] };
async function vIcan() {
  S.ican = await load('ican', '/ican/accounts'); const d = S.ican;
  const tabs = [['new', 'Tạo mới tài khoản', 'plus'], ['store', 'Kho tài khoản', 'users'], ['study', 'Thông tin học tập', 'chart']];
  const head = `<div class="ican-hero"><div><span class="eyebrow">ICAN Learning</span><h2>Nền tảng học tập ICAN</h2><p>Tạo tài khoản học cho khách hàng, quản lý tài khoản đã tạo và theo dõi tiến độ học tập.</p></div><div class="ih-stats"><div><b>${d.items.length}</b><span>Tài khoản</span></div><div><b>${d.items.filter((x) => x.learning.length).length}</b><span>Đang học</span></div></div></div>
    <div class="seg ican-tabs">${tabs.map(([k, l, i]) => `<button class="${S.icanTab === k ? 'on' : ''}" data-act="icantab" data-k="${k}">${ico(i)}${l}</button>`).join('')}</div>`;
  const links = `<div class="card"><h3>Đăng nhập mua khoá học hoặc học tập theo sản phẩm</h3><div class="plinks">${d.links.map((l) => `<a class="plink t-${esc(l.tone || 'blue')}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}${ico('ext')}</a>`).join('')}</div></div>`;
  if (S.icanTab === 'new') return head + icanForm() + links;
  if (S.icanTab === 'study') return head + icanStudy(d.items);
  const q = S.icanQ, f = (v, x) => !v || String(x || '').toLowerCase().includes(String(v).toLowerCase());
  const rows = d.items.filter((x) => f(q.name, x.full_name) && f(q.email, x.email) && f(q.phone, x.phone) && f(q.user, x.username));
  const pages = Math.max(1, Math.ceil(rows.length / S.icanSize)); S.icanPage = Math.min(S.icanPage, pages - 1);
  const pageRows = rows.slice(S.icanPage * S.icanSize, (S.icanPage + 1) * S.icanSize);
  const filt = `<form class="card ifilter" id="icf"><div class="ifl"><div class="fld"><label>Tên học viên</label><input name="name" value="${esc(q.name || '')}" placeholder="Nhập tên học viên"></div><div class="fld"><label>Email</label><input name="email" value="${esc(q.email || '')}" placeholder="Nhập email"></div><div class="fld"><label>Số điện thoại</label><input name="phone" value="${esc(q.phone || '')}" placeholder="Nhập số điện thoại"></div><div class="fld"><label>Tài khoản</label><input name="user" value="${esc(q.user || '')}" placeholder="Nhập tên tài khoản"></div></div>
    <div class="ifa"><button type="button" class="btn line" data-act="icanReset">Cài lại</button><button class="btn">${ico('search')}Áp dụng</button></div></form>`;
  const tbl = `<div class="card flush">${rows.length ? `<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Tài khoản ICAN Learning</th><th>Họ và tên</th><th>Số điện thoại</th><th>Email</th><th>Ngày sinh</th><th>Người đại diện</th><th>Trạng thái</th><th>Ngày tạo</th></tr></thead><tbody>${pageRows.map((x) => `<tr class="click" data-act="icanView" data-id="${esc(x.id)}"><td><b>${esc(x.username)}</b></td><td class="nm"><b>${esc(x.full_name)}</b><span>${esc(x.gender_name)}</span></td><td style="white-space:nowrap">${esc(x.dial_code)} ${esc(String(x.phone).replace(/^0/, ''))}</td><td>${esc(x.email)}</td><td>${dmy(x.dob)}</td><td class="nm"><b style="font-weight:500">${esc(x.rep_name)}</b><span>${esc(x.rep_phone)}</span></td><td>${pill(...(ICAN_ST[x.status] || [x.status, 'p-mut']))}</td><td>${fday(x.created_at)}</td></tr>`).join('')}</tbody></table></div>
    <div class="pager"><span>Dòng trên trang <select data-act-change="icanSize" class="sel">${[5, 10, 20, 50].map((n) => `<option ${S.icanSize === n ? 'selected' : ''}>${n}</option>`).join('')}</select></span><span>${S.icanPage * S.icanSize + 1} đến ${Math.min(rows.length, (S.icanPage + 1) * S.icanSize)} của ${rows.length}</span><button class="icon-btn" data-act="icanPg" data-k="-1" ${S.icanPage ? '' : 'disabled'} aria-label="Trang trước">${ico('back')}</button><button class="icon-btn flip" data-act="icanPg" data-k="1" ${S.icanPage < pages - 1 ? '' : 'disabled'} aria-label="Trang sau">${ico('back')}</button></div>`
    : empty(d.items.length ? 'Không có tài khoản khớp bộ lọc' : 'Chưa có tài khoản. Chuyển sang Tạo mới tài khoản để tạo tài khoản đầu tiên.')}</div>`;
  return head + filt + tbl + links;
}
function icanForm() {
  const opt = (arr) => arr.map((p) => `<option>${esc(p)}</option>`).join('');
  return `<form id="icn" class="ican-form" autocomplete="off">
    <div class="card"><h3>Hồ sơ học viên</h3><div class="g2">
      <div class="fld"><label>Họ *</label><input name="last_name" required placeholder="Nguyễn"></div><div class="fld"><label>Tên *</label><input name="first_name" required placeholder="Minh Khang"></div>
      <div class="fld"><label>Ngày sinh *</label><input name="dob" type="date" required max="${todayVN()}"></div><div class="fld"><label>Giới tính *</label><select name="gender" required><option value="">Chọn giới tính</option><option value="male">Nam</option><option value="female">Nữ</option><option value="other">Khác</option></select></div>
      <div class="fld"><label>Email *</label><input name="email" type="email" required placeholder="email@vidu.com"></div><div class="fld"><label>Số điện thoại *</label><div class="dial"><span>+84</span><input name="phone" type="tel" required placeholder="912 345 678"></div></div>
      <div class="fld"><label>Mật khẩu * (tối thiểu 8 ký tự)</label><input name="password" type="password" minlength="8" required autocomplete="new-password"></div><div class="fld"><label>Xác nhận mật khẩu *</label><input name="password_confirm" type="password" minlength="8" required autocomplete="new-password"></div></div></div>
    <div class="cols one-one"><div class="card"><h3>Địa chỉ</h3><div style="display:grid;gap:14px"><div class="fld"><label>Tỉnh / Thành phố *</label><select name="province" required><option value="">Chọn Tỉnh / Thành phố</option>${opt(PROVINCES)}</select></div><div class="fld"><label>Địa chỉ</label><textarea name="address" rows="3" placeholder="Số nhà, đường, phường/xã"></textarea></div></div></div>
      <div class="card"><h3>Người đại diện</h3><div style="display:grid;gap:14px"><div class="g2"><div class="fld"><label>Tên người đại diện *</label><input name="rep_name" required></div><div class="fld"><label>Email người đại diện *</label><input name="rep_email" type="email" required></div></div><div class="fld"><label>Số điện thoại người đại diện *</label><div class="dial"><span>+84</span><input name="rep_phone" type="tel" required></div></div></div></div></div>
    <div class="err" id="icn-err"></div>
    <div class="form-act"><span class="mut" style="font-size:12px;margin-right:auto">Chế độ giả lập: tài khoản được lưu trong AMS với trạng thái Chờ đồng bộ, chưa gửi sang hệ thống ICAN.</span><button type="reset" class="btn line">Cài lại</button><button class="btn" id="icn-go">${ico('plus')}Đăng ký tài khoản</button></div></form>`;
}
function icanStudy(items) {
  if (!items.length) return `<div class="card">${empty('Chưa có học viên nào được gán cho đại sứ này.')}</div>`;
  return `<div class="gal">${items.map((x) => `<div class="card study"><div class="who" style="margin-bottom:12px"><div class="avt">${esc(initials(x.full_name))}</div><div class="t"><b>${esc(x.full_name)}</b><span>${esc(x.username)}, ${esc(x.phone)}</span></div>${pill(...(ICAN_ST[x.status] || [x.status, 'p-mut']))}</div>
    ${x.learning.length ? x.learning.map((l) => { const pct = l.sessions_total ? Math.round((l.sessions_done / l.sessions_total) * 100) : 0; return `<div class="course"><div class="ch"><b>${esc(l.course)}</b><span>${esc(l.teacher || '')}</span></div><div class="bar ${pct >= 100 ? 'ok' : ''}"><i style="width:${pct}%"></i></div>
      <div class="cs"><span>${l.sessions_done}/${l.sessions_total} buổi (${pct}%)</span>${l.attendance != null ? `<span>Chuyên cần ${l.attendance}%</span>` : ''}${l.score ? `<span>Đánh giá: ${esc(l.score)}</span>` : ''}<span>Học gần nhất ${dmy(l.last_active)}</span></div></div>`; }).join('') : `<div class="empty" style="padding:16px">Chưa có dữ liệu học tập. Học viên chưa kích hoạt khoá học.</div>`}</div>`).join('')}</div>`;
}
function icanViewSheet(id) {
  const x = (S.ican.items || []).find((a) => a.id === id); if (!x) return;
  const row = (l, v) => `<div class="item plain"><div class="mid kv"><span>${l}</span><b>${esc(v || 'Chưa có')}</b></div></div>`;
  sheet(`<h2>${esc(x.full_name)}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><div>${pill(...(ICAN_ST[x.status] || [x.status, 'p-mut']))}</div>
    <div class="card" style="background:#fafbfd;box-shadow:none"><div class="list">${row('Tài khoản ICAN Learning', x.username)}${row('Ngày sinh, giới tính', `${dmy(x.dob)}, ${x.gender_name}`)}${row('Số điện thoại', x.dial_code + ' ' + String(x.phone).replace(/^0/, ''))}${row('Email', x.email)}${row('Địa chỉ', [x.address, x.province].filter(Boolean).join(', '))}${row('Người đại diện', `${x.rep_name}, ${x.rep_phone}, ${x.rep_email}`)}</div></div>
    <button class="btn ghost block" data-act="icanStudyGo">${ico('chart')}Xem thông tin học tập</button>`);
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
function profileSheet() {
  const me = S.today.me;
  sheet(`<h2>Sửa thông tin cá nhân<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <form id="prf" style="display:grid;gap:14px"><div class="fld"><label>Họ và tên</label><input value="${esc(me.name)}" disabled></div>
      <div class="fld"><label>Số điện thoại</label><input name="phone" type="tel" value="${esc(me.phone || '')}" required autocomplete="tel"></div>
      <div class="fld"><label>Email</label><input name="email" type="email" value="${esc(me.email || '')}" required autocomplete="email"></div>
      <p class="mut" style="margin:0;font-size:12px">Số điện thoại và email cũng là thông tin đăng nhập. Họ tên và mã đại sứ chỉ Agent Success được đổi.</p>
      <div class="err" id="prf-e"></div><button class="btn block">Lưu thay đổi</button></form>`);
  $('#prf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { const r = await api('/me', { method: 'PATCH', body: f }); Object.assign(S.today.me, { phone: r.phone, email: r.email }); cset('today', S.today); closeSheet(); toast('Đã cập nhật thông tin'); shell(); } catch (er) { $('#prf-e').textContent = er.message; } };
}
// Ảnh đại diện: cắt vuông giữa và thu về 256px trên trình duyệt trước khi gửi
function pickAvatar() {
  const inp = $('#av-file'); if (!inp) return; inp.value = '';
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; if (f.size > 8e6) return toast('Ảnh quá lớn, hãy chọn ảnh dưới 8MB');
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = async () => { const n = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 256;
      c.getContext('2d').drawImage(img, (img.width - n) / 2, (img.height - n) / 2, n, n, 0, 0, 256, 256); URL.revokeObjectURL(url);
      const data = c.toDataURL('image/jpeg', 0.86);
      sheet(`<h2>Ảnh đại diện mới<button class="x" data-act="close" aria-label="Đóng">✕</button></h2><div style="display:grid;place-items:center"><img src="${data}" alt="" style="width:160px;height:160px;border-radius:50%;object-fit:cover;border:4px solid var(--pri5)"></div>
        <div class="two">${S.today.me.avatar ? '<button class="btn danger" id="av-rm">Gỡ ảnh</button>' : '<button class="btn line" data-act="close">Huỷ</button>'}<button class="btn" id="av-ok">Lưu ảnh</button></div>`);
      const save = async (v) => { try { await api('/me', { method: 'PATCH', body: { avatar: v } }); S.today.me.avatar = v; cset('today', S.today); closeSheet(); toast(v ? 'Đã cập nhật ảnh đại diện' : 'Đã gỡ ảnh đại diện'); shell(); } catch (er) { toast(er.message); } };
      $('#av-ok').onclick = () => save(data); if ($('#av-rm')) $('#av-rm').onclick = () => save(null); };
    img.onerror = () => toast('Không đọc được ảnh'); img.src = url; };
  inp.click();
}
async function share(text) {
  try { if (navigator.share) return await navigator.share({ title: 'Galaxy Education', text: 'Đăng ký hoặc tìm hiểu cùng Galaxy Education', url: text }); } catch { return; }
  copy(text);
}
async function shareText(text) {
  try { if (navigator.share) return await navigator.share({ title: 'Galaxy Education', text }); } catch { return; }
  copy(text);
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Đã sao chép'); } catch { toast('Không sao chép được, hãy giữ để chọn'); } }

/* ---------- Hành động ---------- */
async function refresh() { S.stale = false; try { S.today = await load('today', '/today'); } catch (e) { if (e.status === 401) return; } shell(); }
function go(k) {
  if (k === 'rank') { S.tab = 'team'; S.teamTab = 'rank'; } else if (k === 'team') { S.tab = 'team'; S.teamTab = 'team'; } else if (V[k]) S.tab = k; else return;
  history.replaceState(null, '', '#' + (k === 'rank' ? 'rank' : S.tab)); const same = lastTab === S.tab; shell(); if (!same) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
const acts = {
  go: (el) => go(el.dataset.k),
  grp: (el) => { const g = el.closest('.grp'); const shut = !g.classList.contains('shut'); g.classList.toggle('shut', shut); UI.grp[el.dataset.k] = shut; saveUI(); moveInd(); setTimeout(() => moveInd(), 260); },
  rail: () => { UI.rail = !UI.rail; saveUI(); $('.shell').classList.toggle('rail', UI.rail); setTimeout(() => moveInd(true), 280); },
  copyLink: () => copy(S.today.me.affiliate_link),
  ofilter: (el) => { S.orderFilter = el.dataset.k; view(); },
  order: async (el) => { if (!S.orders) { try { S.orders = await load('orders_', '/orders?size=100'); } catch (e) { return toast(e.message); } } orderSheet(el.dataset.id); },
  rates: () => go('rates'), newOrder, addContact, addProspect, goal: goalSheet, pw: () => pwSheet(false), notifs: () => go('notices'), close: closeSheet,
  profile: profileSheet, avatarPick: pickAvatar,
  togglePw: (el) => { const i = $('#l-pw'); i.type = i.type === 'password' ? 'text' : 'password'; el.classList.toggle('on', i.type === 'text'); },
  ranktab: (el) => { S.rankTab = el.dataset.k; view(); },
  brandCamp: (el) => brandCampSheet(el.dataset.k),
  ressec: (el) => { S.resSec = el.dataset.k; S.resCat = ''; view(); },
  resbrand: (el) => { S.resBrand = el.dataset.k; S.resCat = ''; view(); },
  readAll: () => markNotif(null, true),
  readOne: (el) => { const n = (S.notices || []).find((x) => x.id === el.dataset.id); if (n && !n.read) markNotif([n.id], true); },
  unreadOne: (el) => markNotif([el.dataset.id], false),
  icantab: (el) => { S.icanTab = el.dataset.k; shell(); },
  icanGo: (el) => { S.icanTab = el.dataset.k; go('ican'); },
  icanReset: () => { S.icanQ = {}; S.icanPage = 0; view(); },
  icanPg: (el) => { S.icanPage = Math.max(0, S.icanPage + +el.dataset.k); view(); },
  icanView: (el) => icanViewSheet(el.dataset.id),
  icanStudyGo: () => { closeSheet(); S.icanTab = 'study'; shell(); },
  scope: (el) => { S.scope = el.dataset.k; view(); },
  ctab: (el) => { S.cTab = el.dataset.k; view(); },
  nfilter: (el) => { S.noticeFilter = el.dataset.k; view(); },
  rescat: (el) => { S.resCat = el.dataset.k; view(); },
  campaign: (el) => campaignSheet(el.dataset.id),
  copyContent: (el) => copy(contentText(el.dataset.id)),
  shareContent: (el) => shareText(contentText(el.dataset.id)),
  teamtab: (el) => { S.teamTab = el.dataset.k; shell(); },
  qrtab: (el) => { S.qrTab = el.dataset.k; view(); },
  copyText: (el) => copy(el.dataset.text), share: (el) => share(el.dataset.text),
  invite: () => share(S.today.me.recruit_link),
  logout: async () => { lastTab = null; try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } wipe(); S.catalog = S.lib = S.orders = S.team = S.contacts = null; showLogin(); },
  completeDeposit: async (el) => {
    if (!confirm('Xác nhận khách đã thanh toán phần còn lại?')) return; el.disabled = true;
    try { await api(`/orders/${el.dataset.id}/complete-deposit`, { method: 'POST', body: {} }); closeSheet(); toast('Đã hoàn thiện cọc'); S.orders = null; await refresh(); } catch (e) { toast(e.message); el.disabled = false; }
  },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && acts[el.dataset.act]) { if (el.tagName === 'A') return; e.preventDefault(); e.stopPropagation(); if (el.dataset.act === 'go') closeSheet(); acts[el.dataset.act](el); } });
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'icf') { e.preventDefault(); S.icanQ = Object.fromEntries(new FormData(e.target)); S.icanPage = 0; return view(); }
  if (e.target.id !== 'icn') return; e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)); const b = $('#icn-go'); $('#icn-err').textContent = '';
  if (f.password !== f.password_confirm) { $('#icn-err').textContent = 'Mật khẩu xác nhận không khớp'; return; }
  b.disabled = true;
  try { const a = await api('/ican/accounts', { method: 'POST', body: f }); toast('Đã tạo tài khoản ' + a.username); S.icanTab = 'store'; S.icanPage = 0; shell(); }
  catch (er) { $('#icn-err').textContent = er.message; b.disabled = false; }
});
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-act-change]'); if (!el) return; const k = el.dataset.actChange;
  if (k === 'obrand') { S.orderBrand = el.value; return view(); }
  if (k === 'rescamp') { S.resCamp = el.value; return view(); }
  if (k === 'icanSize') { S.icanSize = +el.value; S.icanPage = 0; return view(); }
  const path = k === 'clevel' ? '/contacts/' : k === 'plevel' ? '/prospects/' : null; if (!path) return;
  try { await api(path + el.dataset.id, { method: 'PATCH', body: { level: +el.value } }); toast('Đã cập nhật'); if (k === 'plevel') { S.prospects = null; try { S.today = await load('today', '/today'); } catch { /* offline */ } } } catch (er) { toast(er.message); }
});

/* ---------- Khởi động ---------- */
async function boot(forcePw) {
  const h = location.hash.slice(1);
  if (h === 'rank') { S.tab = 'team'; S.teamTab = 'rank'; } else if (V[h]) S.tab = h;
  try { S.today = await load('today', '/today'); } catch (e) { if (e.status === 401) return showLogin(); if (!cget('today')) return showLogin('Không kết nối được máy chủ'); }
  shell(); if (forcePw || S.today.me.must_change_password) pwSheet(true);
  flush();
}
window.addEventListener('online', async () => { await flush(); refresh(); });
window.addEventListener('offline', () => { S.stale = true; if (S.today) shell(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
})();
