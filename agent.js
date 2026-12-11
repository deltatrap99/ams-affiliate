/* Cổng Đại sứ AMS — SPA nhỏ, không phụ thuộc thư viện. Offline-first: cache dữ liệu gần nhất + hàng đợi tạo đơn. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => Math.round(n || 0).toLocaleString('vi-VN') + 'đ';
const ico = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
const fmt = (iso) => iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fday = (iso) => iso ? new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const short = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',').replace(',0', '') + ' tr' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n || 0));
const BRAND_IMG = ['icanconnect', 'hocmai', 'funix'];
const brandMark = (g, cls = '', label = '') => (BRAND_IMG.includes(g) ? `<img class="bl ${cls}" src="/brand-${g}.png" alt="${esc(label)}">` : `<span class="mono">${esc((label || '?').slice(0, 1))}</span>`);
const avtHtml = (me, cls = '') => `<div class="avt ${cls}">${me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc(initials(me.name))}</div>`;
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

const S = { tab: 'today', today: null, stale: false, orders: null, orderFilter: '', team: null, contacts: null, catalog: null, lib: null, notifs: null, qrTab: 'sell', qrBrand: '', qrProd: '', teamTab: 'team', orderBrand: '', cTab: 'cust', prospects: null, scope: 'me', camp: null, campBrand: '', eliteTab: 'quarter', res: null, resSection: 'admissions', resCat: '', resQ: '', noticeFilter: '', notices: null, rankTab: 'sales', rankMonth: '', icPage: 1, icSize: 5, icF: { name: '', email: '', phone: '', username: '' }, icOpen: true };
const TABS = [['today', 'Hôm nay', 'home'], ['orders', 'Đơn hàng', 'bag'], ['team', 'Đội nhóm', 'users'], ['contacts', 'Contact', 'contact'], ['me', 'Tôi', 'user']];
const LVN = { 0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered', 5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted' };
const STATUS = { new: ['New', 'p-info'], core: ['Core', 'p-ok'], at_risk: ['At-risk', 'p-warn'], inactive: ['Inactive', 'p-bad'], churned: ['Churned', 'p-mut'] };
const SUBPAGES = ['campaigns', 'resources', 'notices', 'rates', 'icnew', 'icaccounts', 'icstudy'];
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
function sheet(html, { lock = false, wide = false, pop = false } = {}) {
  closeSheet();
  const s = document.createElement('div'); s.className = 'scrim'; s.id = 'scrim';
  s.innerHTML = `<div class="sheet ${wide ? 'wide' : ''} ${pop ? 'popsheet' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  if (!lock) s.addEventListener('click', (e) => { if (e.target === s) closeSheet(); });
  document.body.appendChild(s); return s.firstElementChild;
}
const closeSheet = () => { const s = $('#scrim'); if (s) s.remove(); S.sheetKind = ''; };
const pill = (t, c) => `<span class="pill ${c}">${esc(t)}</span>`;
const stPill = (k) => (STATUS[k] ? pill(STATUS[k][0], STATUS[k][1]) : '');
const empty = (t, icon = 'info') => `<div class="empty"><i>${ico(icon)}</i><p>${esc(t)}</p></div>`;
// Quy tắc hiển thị của Mark: dòng 1 là Mã Đại sứ, dòng 2 là Cấp bậc; không dùng dấu chấm giữa các từ.
const idLines = (me) => `<span>Mã Đại sứ: ${esc(me.code)}</span><span>Cấp bậc: L${me.level} ${esc(me.level_name || LVN[me.level] || '')}</span>`;
const kpi = (label, value, sub, icon, tone = '') => `<div class="kpi"><div class="l"><i class="${tone}">${ico(icon)}</i>${esc(label)}</div><div class="v">${value}</div><div class="s">${sub || '&nbsp;'}</div></div>`;
const hello = () => { const h = +new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 13); return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'; };
const firstName = (n) => String(n || '').trim().split(/\s+/).slice(-2).join(' ');

/* ---------- Đăng nhập ---------- */
function showLogin(msg) {
  closeSheet(); S.today = null;
  root.innerHTML = `<div class="login"><section class="hero-side"><div class="hs-in"><div class="logo-card"><img src="/ge-logo-full.png" alt="Galaxy Online Education, ICAN, HOCMAI, FUNiX"></div>
      <h2>Cổng Đại sứ Giáo dục</h2><p>Theo dõi thu nhập, tạo đơn, quản lý đội nhóm và công cụ bán hàng trong một nơi, trên cả máy tính và điện thoại.</p>
      <ul class="feat"><li><span>${ico('chart')}</span>Hoa hồng cập nhật theo từng đơn</li><li><span>${ico('users')}</span>Đội nhóm và xếp hạng theo tháng</li><li><span>${ico('qr')}</span>Mã QR và link giới thiệu cá nhân</li></ul></div>
      <small>Hotline hỗ trợ: 0977 515 855</small></section>
    <section class="form-side"><div class="mlogo"><img src="/ge-logo-full.png" alt="Galaxy Online Education"></div>
      <form id="lf" autocomplete="on"><div class="lh"><h1>Đăng nhập</h1><p>Dùng mã đại sứ, email hoặc số điện thoại đã đăng ký.</p></div>
      <div class="fld"><label>Mã đại sứ, email hoặc SĐT</label><input name="login" required autocomplete="username" placeholder="GE-10001" autocapitalize="off"></div>
      <div class="fld"><label>Mật khẩu</label><div class="pw"><input name="password" id="lpw" type="password" required autocomplete="current-password"><button type="button" class="eye" data-act="eye" data-t="lpw" aria-label="Hiện mật khẩu">${ico('eye')}</button></div></div>
      <div class="err" id="le">${esc(msg || '')}</div>
      <button class="btn block lg">Đăng nhập</button>
      <p class="lf">Chưa có mã? <a href="/register-agent.html">Đăng ký đại sứ</a><br>Quên mật khẩu? Liên hệ Agent Success để được cấp lại.</p></form></section></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const b = $('#lf .btn'); b.disabled = true; $('#le').textContent = '';
    try { const r = await api('/auth/login', { method: 'POST', body: f }); wipe(); await boot(r.must_change_password); }
    catch (er) { $('#le').textContent = er.message; b.disabled = false; }
  };
}

/* ---------- Khung ứng dụng ---------- */
const TITLES = {
  today: () => ['Tổng quan', 'Kết quả kinh doanh và việc cần làm của bạn'],
  orders: () => ['Đơn hàng', 'Theo dõi đơn của bạn và hoàn thiện cọc'],
  team: () => S.teamTab === 'rank' ? ['Xếp hạng', 'Bảng xếp hạng đại sứ theo tháng'] : ['Đội nhóm', 'Thành viên trực tiếp và doanh thu của đội'],
  contacts: () => ['Contact', 'Khách hàng tiềm năng và contact tuyển dụng'],
  me: () => ['Hồ sơ và công cụ', 'Thông tin cá nhân, mã QR, kịch bản tư vấn và tài nguyên'],
  campaigns: () => ['Chiến dịch', 'Chiến dịch theo thương hiệu, School Summit và Galaxy Elite Awards'],
  resources: () => ['Tài nguyên nội dung', 'Nội dung tuyển sinh và tuyển dụng sẵn sàng để đăng, kèm link của bạn'],
  notices: () => ['Thông báo từ Galaxy Education', 'Thông báo chương trình, đơn hàng, đội nhóm và khách hàng'],
  rates: () => ['Bảng hoa hồng', 'Tỉ lệ hoa hồng theo sản phẩm, cập nhật hàng tháng'],
  icnew: () => ['Tạo mới tài khoản ICAN Learning', 'Đăng ký thông tin học viên trên ICAN Learning Platform'],
  icaccounts: () => ['Kho tài khoản ICAN Learning', 'Các tài khoản học viên do bạn tạo'],
  icstudy: () => ['Thông tin học tập ICAN Learning', 'Tra cứu thông tin học tập của học viên'],
};
const IC_NAV = [['icnew', 'Tạo mới tài khoản', 'userplus'], ['icaccounts', 'Kho tài khoản', 'folder'], ['icstudy', 'Thông tin học tập', 'study']];
const uiGet = () => { try { return JSON.parse(localStorage.getItem('ams_ui')) || {}; } catch { return {}; } };
const uiSet = (o) => { try { localStorage.setItem('ams_ui', JSON.stringify({ ...uiGet(), ...o })); } catch { /* quota */ } };
const navGroups = (ican) => [
  { id: 'work', label: 'Làm việc', items: [['today', 'Tổng quan', 'home'], ['orders', 'Đơn hàng', 'bag', 'deposits'], ['team', 'Đội nhóm', 'users'], ['rank', 'Xếp hạng', 'trophy'], ['contacts', 'Contact', 'contact']] },
  ...(ican ? [{ id: 'ican', label: 'ICAN Learning Platform', items: IC_NAV }] : []),
  { id: 'res', label: 'Tài nguyên', items: [['campaigns', 'Chiến dịch', 'megaphone'], ['resources', 'Tài nguyên nội dung', 'book'], ['rates', 'Bảng hoa hồng', 'percent'], ['notices', 'Thông báo từ Galaxy', 'bell', 'notif']] },
  { id: 'acc', label: 'Tài khoản', items: [['me', 'Hồ sơ và mã QR', 'user']] },
];
const isActive = (k) => (k === 'rank' ? S.tab === 'team' && S.teamTab === 'rank' : k === 'team' ? S.tab === 'team' && S.teamTab !== 'rank' : S.tab === k);
const viewKey = () => S.tab + (S.tab === 'team' ? ':' + S.teamTab : '');

/* Khung được dựng một lần, các lần sau chỉ cập nhật phần thay đổi để thanh bên không bị nháy khi chuyển trang. */
function buildShell(ican) {
  const closed = uiGet().closed || {};
  const grp = (g) => `<div class="ng ${closed[g.id] ? 'closed' : ''}" data-g="${g.id}"><button class="grp" data-act="grp" data-g="${g.id}" aria-expanded="${closed[g.id] ? 'false' : 'true'}"><span>${esc(g.label)}</span>${ico('chevd')}</button>
      <div class="gi"><div class="gin">${g.items.map(([k, l, i, bd]) => `<button class="nv" data-act="go" data-k="${k}" data-nav="${k}" title="${esc(l)}"><span class="ni">${ico(i)}</span><span class="nl">${esc(l)}</span>${bd ? `<span class="bg" data-badge="${bd}" hidden></span>` : ''}</button>`).join('')}</div></div></div>`;
  root.dataset.ican = ican ? '1' : '0';
  root.innerHTML = `<div class="shell ${uiGet().rail ? 'rail' : ''}">
    <aside class="side"><div class="brand"><div class="bw"><img src="/ge-wordmark.png" alt="Galaxy Online Education"><small>Cổng Đại sứ</small></div><button class="rail-btn" data-act="rail" aria-label="Thu gọn hoặc mở rộng menu" title="Thu gọn hoặc mở rộng menu">${ico('panel')}</button></div>
      <nav aria-label="Menu chính">${navGroups(ican).map(grp).join('')}</nav>
      <div class="me"><div class="who" data-me="who"></div><div class="mrow"><span data-me="pill"></span><button class="out" data-act="logout" title="Đăng xuất">${ico('logout')}<span>Đăng xuất</span></button></div></div></aside>
    <div class="main">
      <div class="mbrand"><img src="/ge-wordmark.png" alt="Galaxy Online Education"></div>
      <header class="mhead"><div class="who" data-me="who"></div><span data-bell></span></header>
      <div class="topbar"><div class="tt"><h1 id="tb-title"></h1><p id="tb-sub"></p></div><div class="act"><button class="btn" data-act="newOrder">${ico('plus')}Tạo đơn nhanh</button><span data-bell></span></div></div>
      <div id="banners"></div>
      <div class="subhead only-m hide" id="subhead"><button data-act="go" data-k="me" aria-label="Quay lại">${ico('back')}</button><div><b id="sh-title"></b></div></div>
      <div class="content" id="view"></div></div></div>
    <button class="fab" id="fab" data-act="newOrder" aria-label="Tạo đơn nhanh">${ico('plus')}Tạo đơn</button>
    <nav class="tabs" aria-label="Điều hướng"><div class="in">${TABS.map(([k, l, i]) => `<button data-act="go" data-k="${k}" data-tab="${k}">${ico(i)}${l}${k === 'orders' ? '<span class="badge" data-badge="deposits" hidden></span>' : ''}</button>`).join('')}</div></nav>`;
}
function patch() {
  const t = S.today, me = t.me, pend = outbox().length;
  const [title, subt] = TITLES[S.tab]();
  const sub = SUBPAGES.includes(S.tab);
  const dep = t.actions.deposits_due.length, unread = t.notifications.unread;
  $$('[data-nav]').forEach((b) => { const on = isActive(b.dataset.nav); b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const tabOn = (k) => (k === 'me' ? S.tab === 'me' || sub : S.tab === k);
  $$('[data-tab]').forEach((b) => b.classList.toggle('on', tabOn(b.dataset.tab)));
  $$('[data-badge]').forEach((b) => { const n = b.dataset.badge === 'deposits' ? dep : unread; b.textContent = n || ''; b.hidden = !n; });
  const who = `${avtHtml(me)}<div class="t"><b>${esc(me.name)}</b>${idLines(me)}</div>`;
  $$('[data-me=who]').forEach((el) => { if (el.dataset.k !== who) { el.innerHTML = who; el.dataset.k = who; } });
  $$('[data-me=pill]').forEach((el) => { el.innerHTML = stPill(me.status_layer); });
  const bell = `<button class="icon-btn" data-act="notifs" aria-label="Thông báo">${ico('bell')}${unread ? `<span class="dot">${unread}</span>` : ''}</button>`;
  $$('[data-bell]').forEach((el) => { el.innerHTML = bell; });
  const h1 = $('#tb-title'); if (h1.textContent !== title) { h1.textContent = title; const tt = $('.topbar .tt'); tt.classList.remove('swap'); void tt.offsetWidth; tt.classList.add('swap'); }
  $('#tb-sub').textContent = subt;
  $('#banners').innerHTML = (S.stale ? '<div class="banner off">Đang xem dữ liệu đã lưu vì không có mạng</div>' : '') + (pend ? `<div class="banner pend">${pend} đơn đang chờ đồng bộ khi có mạng</div>` : '');
  $('#subhead').classList.toggle('hide', !sub); $('#sh-title').textContent = title;
  $('#fab').classList.toggle('hide', S.tab === 'me' || S.tab === 'today' || sub);
}
function shell() {
  const ican = !S.today.portal || S.today.portal.ican;
  if (!$('.shell') || root.dataset.ican !== (ican ? '1' : '0')) buildShell(ican);
  patch(); view();
}
const V = { today: vToday, orders: vOrders, team: vTeam, contacts: vContacts, me: vMe, campaigns: vCampaigns, resources: vResources, notices: vNotices, rates: vRates, icnew: vIcNew, icaccounts: vIcAccounts, icstudy: vIcStudy };
const skeleton = () => '<div class="sk"><div class="sk-row"><i></i><i></i><i></i><i></i></div><div class="sk-card"><i class="w40"></i><i></i><i></i><i class="w70"></i></div></div>';
let vTok = 0, lastKey = null;
async function view() {
  const el = $('#view'); if (!el) return;
  const tok = ++vTok, key = viewKey(), switched = key !== lastKey; lastKey = key;
  let r; try { r = V[S.tab](); } catch (e) { r = Promise.reject(e); }
  const pending = r && typeof r.then === 'function';
  if (pending) { if (switched) el.innerHTML = skeleton(); else el.classList.add('busy'); }
  try {
    const html = await r; if (tok !== vTok) return;
    el.classList.remove('busy'); el.innerHTML = html; if (S.tab === 'icnew') bindIcNew();
  } catch (e) { if (tok !== vTok) return; el.classList.remove('busy'); if (e.status !== 401) el.innerHTML = `<div class="card">${empty(e.message, 'info')}</div>`; }
  if (switched) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
}

/* ---------- Tổng quan ---------- */
const ring = (pct, cls) => `<svg class="ring ${cls || ''}" viewBox="0 0 36 36" aria-hidden="true"><circle class="rb" cx="18" cy="18" r="15.9155"/>${pct > 0 ? `<circle class="rf" cx="18" cy="18" r="15.9155" style="--p:${Math.min(100, pct)}"/>` : ''}</svg>`;
function vToday() {
  const t = S.today, m = t.month, g = t.goal, a = t.actions, rp = t.reports, net = rp.network, pr = rp.prospects[S.scope];
  const perM = `tháng ${rp.month.slice(5)}/${rp.month.slice(0, 4)}`;
  const date = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const delta = m.change_pct == null ? '' : `<span class="hchip ${m.change_pct >= 0 ? 'up' : 'dn'}">${m.change_pct >= 0 ? '+' : '-'}${Math.abs(m.change_pct)}% so với tháng trước</span>`;
  const due = a.deposits_due.map((o) => `<div class="item" data-act="order" data-id="${esc(o.id)}"><div class="av">${ico('wallet')}</div><div class="mid"><b>${esc(o.customer)}</b><span>${esc(o.product)}</span><span>Còn lại ${vnd(o.remaining)}</span></div><div class="end">${o.hours_left != null && o.hours_left <= 24 ? pill(o.hours_left <= 0 ? 'Quá hạn' : 'Còn ' + o.hours_left + ' giờ', 'p-bad') : pill('Hạn ' + fday(o.due_at), 'p-warn')}</div></div>`).join('');
  const leads = a.leads.map((c) => `<div class="item" data-act="go" data-k="contacts"><div class="av">${esc(initials(c.name))}</div><div class="mid"><b>${esc(c.name)}</b><span>${c.age_days} ngày kể từ khi nhận, giai đoạn L${c.level}</span>${c.stale ? '<span style="color:var(--warn)">Cần liên hệ lại</span>' : ''}</div><div class="end">${pill('Còn ' + c.days_left + ' ngày', c.days_left <= 7 ? 'p-bad' : 'p-info')}</div></div>`).join('');
  const taskN = a.deposits_due.length + (a.leads_total || a.leads.length);
  const mx = Math.max(1, ...t.trend.map((x) => x.commission));
  const chart = `<div class="chart" style="--n:${t.trend.length}">${t.trend.map((x, i) => `<div class="c ${i === t.trend.length - 1 ? 'now' : ''}" style="--i:${i}" tabindex="0" data-tip="Tháng ${esc(x.key.slice(5))}: ${vnd(x.commission)}"><div class="ba"><em>${x.commission ? short(x.commission) : ''}</em><div class="b" style="height:${Math.max(2, (x.commission / mx) * 100 * 0.82)}%"></div></div><span>T${esc(x.key.slice(5))}</span></div>`).join('')}</div>`;
  const totalRev = net.personal_revenue + net.team_revenue; const pPct = totalRev ? Math.round((net.personal_revenue / totalRev) * 100) : 0;
  const rows = pr.rows.map((r, i, arr) => `<tr><td>${i === 0 || arr[i - 1].brand !== r.brand ? `<b>${esc(r.brand)}</b>` : ''}</td><td>${esc(r.family)}</td><td class="r">${r.l0}</td><td class="r">${r.l5}</td></tr>`).join('');
  const goalLine = g.remaining ? `Còn thiếu ${vnd(g.remaining)}` : 'Đã đạt mục tiêu';
  return `<section class="hero">
    <div class="hero-l"><span class="hdate">${esc(date)}</span><h2>${hello()}, ${esc(firstName(t.me.name))}</h2>
      <p class="hl">Hoa hồng tạm tính ${perM}</p><div class="hbig">${vnd(m.commission)}</div>
      <div class="hmeta">${delta}${m.pending_commission ? `<span>Chờ hoàn cọc ${vnd(m.pending_commission)}</span>` : ''}</div>
      <div class="hact"><button class="btn hw" data-act="newOrder">${ico('plus')}Tạo đơn nhanh</button><button class="btn hg" data-act="invite">${ico('share')}Chia sẻ link</button><button class="btn hg" data-act="addContact">${ico('userplus')}Thêm contact</button></div></div>
    <div class="hero-r"><div class="ringbox">${ring(g.pct)}<div class="rc"><b>${g.pct}%</b><span>mục tiêu</span></div></div>
      <div class="gt"><b>${vnd(g.achieved)}</b><span>trên ${vnd(g.target)}</span><span class="gl">${goalLine}</span><button class="btn sm hg" data-act="goal">Đổi mục tiêu</button></div></div>
  </section>
  <h3 class="sech">Kết quả ${perM}</h3>
  <div class="kpis">
    ${kpi('Doanh số cá nhân', vnd(net.personal_revenue), `${m.orders} đơn đã thanh toán`, 'chart')}
    ${kpi('Doanh số đội ngũ', vnd(net.team_revenue), `${net.total} đại sứ trong đội ngũ`, 'users', 'v')}
    ${kpi('Chờ hoàn cọc', vnd(m.pending_commission), `${m.pending_orders} đơn hoa hồng dự kiến`, 'wallet', 'o')}
    ${kpi('Đại sứ đang hoạt động', `${net.active}<small style="font-size:15px;color:var(--mut);font-weight:600"> / ${net.total}</small>`, `${net.active_rate}% có đơn trong 30 ngày`, 'users', 'g')}</div>
  <div class="cols two-one">
    <div class="col">
      <div class="card" style="order:3"><h3>Hoa hồng 6 tháng gần nhất<small>Tạm tính</small></h3>${chart}</div>
      <div class="card" style="order:4"><h3>Khách hàng tiềm năng theo sản phẩm
        <div class="seg sm"><button class="${S.scope === 'me' ? 'on' : ''}" data-act="scope" data-k="me">Cá nhân</button><button class="${S.scope === 'team' ? 'on' : ''}" data-act="scope" data-k="team">Cả đội</button></div></h3>
        <div class="funnel"><div><span>L0 Đăng ký</span><b>${pr.l0}</b></div><div class="fa">${ico('chev')}</div><div><span>L5 Hoàn thành học thử</span><b>${pr.l5}</b></div><div class="fcr"><b>${pr.cr == null ? '-' : pr.cr + '%'}</b><span>Chuyển đổi, ${perM}</span></div></div>
        <div style="overflow-x:auto"><table class="tbl compact"><thead><tr><th>Thương hiệu</th><th>Sản phẩm</th><th class="r">L0</th><th class="r">L5</th></tr></thead><tbody>${rows}
        <tr class="sum"><td></td><td><b>Tổng</b></td><td class="r"><b>${pr.l0}</b></td><td class="r"><b>${pr.l5}</b></td></tr></tbody></table></div><p class="mut" style="margin:10px 0 0;font-size:12px">L0: đăng ký qua landing page hoặc testsite. L5: hoàn thành học thử hoặc đánh giá năng lực.</p></div>
    </div>
    <div class="col">
      <div class="card" style="order:1"><h3>Việc cần làm hôm nay${taskN ? `<span class="cnt">${taskN}</span>` : ''}</h3>${due || leads ? `<div class="list">${due}${leads}</div>` : empty('Không có việc gấp. Hãy tạo đơn mới hoặc chia sẻ link giới thiệu.', 'check')}${a.leads_total > a.leads.length ? `<div class="empty">Còn ${a.leads_total - a.leads.length} contact khác</div>` : ''}</div>
      ${t.next_step ? `<div class="card next" style="order:2"><b>${esc(t.next_step.title)}</b><div style="font-size:13px;margin-top:4px;color:var(--ink2)">${esc(t.next_step.body)}</div></div>` : ''}
      <div class="card" style="order:5"><h3>Cơ cấu doanh số ${perM}<button class="btn sm ghost" data-act="go" data-k="team">Xem đội</button></h3>
        <div class="donut-w"><div class="donut">${ring(pPct, 'dn')}<div class="rc"><b>${pPct}%</b><span>cá nhân</span></div></div>
          <div class="dl"><b>${vnd(totalRev)}</b><span>Tổng doanh số</span>
            <div class="legend"><span><i class="d1"></i>Cá nhân ${vnd(net.personal_revenue)}</span><span><i class="d2"></i>Đội ngũ ${vnd(net.team_revenue)}</span></div></div></div></div>
    </div></div>`;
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
  if (!S.catalog) { try { S.catalog = await load('catalog2', '/catalog'); } catch (e) { return toast(e.message); } }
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
  const seg = `<div class="toolbar"><div class="seg only-m"><button class="${S.teamTab === 'team' ? 'on' : ''}" data-act="teamtab" data-k="team">Đội của tôi</button><button class="${S.teamTab === 'rank' ? 'on' : ''}" data-act="teamtab" data-k="rank">Xếp hạng</button></div>${S.teamTab === 'team' ? `<button class="btn" data-act="invite">${ico('share')}Mời đại sứ mới</button>` : ''}</div>`;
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
const monthOpts = () => { const o = []; const d = new Date(Date.now() + 7 * 3600000); let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1; for (let i = 0; i < 6; i++) { o.push(`${y}-${String(m).padStart(2, '0')}`); m--; if (m === 0) { m = 12; y--; } } return o; };
async function vRank() {
  const mo = S.rankMonth; const d = await load('rank_' + (mo || 'cur'), '/leaderboard' + (mo ? '?month=' + mo : '')); const me = S.today.me; const m = d.me || {};
  const label = (g) => ({ funix: 'FUNIX', hocmai: 'HOCMAI', icanconnect: 'ICAN' }[g] || g);
  const medal = (n) => (n === 1 ? 'background:#fef3c7;color:#92400e' : n === 2 ? 'background:#e2e8f0;color:#334155' : n === 3 ? 'background:#ffedd5;color:#9a3412' : '');
  const list = (arr, mode) => arr.map((r) => `<div class="item plain" style="${r.id === me.id ? 'background:var(--pri5);border-radius:10px;padding-left:10px;padding-right:10px' : ''}"><div class="av" style="${medal(r.rank)}">${r.rank}</div><div class="mid"><b>${esc(r.name)}${r.id === me.id ? ' (bạn)' : ''}</b><span>${mode === 'rec' || mode === 'team' ? 'Mã Đại sứ: ' + esc(r.code) : esc(r.province || '')}</span></div><div class="end">${mode === 'stu' ? r.students + ' học viên' : mode === 'rec' ? r.recruits + ' đại sứ mới' : mode === 'team' ? r.team_size + ' thành viên' : vnd(r.revenue)}</div></div>`).join('');
  const per = d.period.month ? `tháng ${d.period.month.slice(5)}/${d.period.month.slice(0, 4)}` : 'kỳ đã chọn';
  const bar = `<div class="toolbar"><div class="seg"><button class="${S.rankTab === 'sales' ? 'on' : ''}" data-act="ranktab" data-k="sales">Doanh số</button><button class="${S.rankTab === 'recruit' ? 'on' : ''}" data-act="ranktab" data-k="recruit">Tuyển dụng</button></div>
    <select class="sel" data-act-change="rankmonth">${monthOpts().map((x, i) => `<option value="${i ? x : ''}" ${(S.rankMonth || '') === (i ? x : '') ? 'selected' : ''}>Tháng ${x.slice(5)}/${x.slice(0, 4)}${i ? '' : ' (hiện tại)'}</option>`).join('')}</select></div>`;
  if (S.rankTab === 'recruit') {
    return bar + `<div class="kpis">${kpi('Thứ hạng tuyển dụng', m.recruit_rank ? '#' + m.recruit_rank : 'Chưa có', 'Trong ' + per, 'trophy', 'o')}${kpi('Đại sứ bạn tuyển mới', String(m.recruits || 0), per, 'user', 'g')}${kpi('Quy mô đội ngũ', String(m.team_size || 0), m.team_rank ? 'Hạng ' + m.team_rank + ' toàn hệ thống' : 'Toàn bộ các tầng', 'users', 'v')}${kpi('Đại sứ có tuyển mới', String(d.recruit_participants || 0), per, 'check')}</div>
      <div class="cols one-one"><div class="card"><h3>Top 10 tuyển dụng<small>Đại sứ mới mở mã, ${per}</small></h3>${d.top_recruit.length ? `<div class="list">${list(d.top_recruit, 'rec')}</div>` : empty('Chưa có đại sứ nào tuyển mới trong kỳ')}</div>
      <div class="card"><h3>Top 10 quy mô đội ngũ<small>Tổng số thành viên các tầng</small></h3>${d.top_team.length ? `<div class="list">${list(d.top_team, 'team')}</div>` : empty('Chưa có dữ liệu')}</div></div>`;
  }
  const grp = Object.entries(d.by_group).map(([g, l]) => `<div class="card"><h3>${esc(label(g))}<small>Top 3 doanh thu</small></h3><div class="list">${list(l)}</div></div>`).join('');
  return bar + `<div class="kpis">${kpi('Thứ hạng doanh thu', m.revenue_rank ? '#' + m.revenue_rank : 'Chưa có', 'Trong ' + per, 'trophy', 'o')}${kpi('Doanh thu của bạn', vnd(m.revenue), per, 'chart')}${kpi('Học viên của bạn', String(m.students || 0), m.students_rank ? 'Hạng ' + m.students_rank : 'Chưa xếp hạng', 'users', 'v')}${kpi('Đại sứ có doanh số', String(d.participants), per, 'check', 'g')}</div>
    <div class="cols one-one"><div class="card"><h3>Top 10 doanh thu</h3>${d.top_revenue.length ? `<div class="list">${list(d.top_revenue)}</div>` : empty('Chưa có đơn thanh toán trong kỳ')}</div>
    <div class="card"><h3>Top 10 số học viên</h3>${d.top_students.length ? `<div class="list">${list(d.top_students, 'stu')}</div>` : empty('Chưa có dữ liệu')}</div></div>
    ${grp ? `<div class="cols one-one">${grp}</div>` : ''}`;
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
  if (!S.catalog) { try { S.catalog = await load('catalog2', '/catalog'); } catch (e) { return toast(e.message); } }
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
  // Bán hàng: mỗi sản phẩm một link riêng (mã đại sứ gắn sẵn); Tuyển dụng: một link chung
  const sl = me.sales_links || [];
  const brands = [...new Set(sl.map((x) => x.group))];
  if (!brands.includes(S.qrBrand)) S.qrBrand = brands[0] || '';
  const inBrand = sl.filter((x) => x.group === S.qrBrand);
  if (!inBrand.some((x) => x.key === S.qrProd)) S.qrProd = (inBrand[0] || {}).key || '';
  const prod = sl.find((x) => x.key === S.qrProd);
  const sell = S.qrTab === 'sell';
  const link = sell ? (prod ? prod.url : me.affiliate_link) : me.recruit_link;
  const qrSrc = `/api/agent/qr.svg?t=${sell ? 'sell' : 'recruit'}${sell && prod ? '&p=' + encodeURIComponent(prod.key) : ''}&v=${encodeURIComponent(me.code)}`;
  const picker = sell && sl.length ? `<div class="sp"><div class="sp-b">${brands.map((g) => { const b = sl.find((x) => x.group === g); return `<button class="${g === S.qrBrand ? 'on' : ''}" data-act="qrBrand" data-k="${esc(g)}">${esc(b.brand)}<em>${sl.filter((x) => x.group === g).length}</em></button>`; }).join('')}</div>
      <div class="sp-p">${inBrand.map((x) => `<button class="${x.key === S.qrProd ? 'on' : ''}" data-act="qrProd" data-k="${esc(x.key)}">${esc(x.name)}</button>`).join('')}</div></div>` : '';
  const prodNote = sell && prod ? `<div class="sp-now">${ico('link')}<span>Link tuyển sinh <b>${esc(prod.brand)} · ${esc(prod.name)}</b> · ${prod.clicks_30d || 0} lượt bấm trong 30 ngày</span></div>` : '';
  const allLinks = sell && sl.length ? `<div class="card"><h3>Tất cả link bán hàng<small>${sl.length} sản phẩm</small></h3><div class="sl">${brands.map((g) => `<div class="sl-g"><span>${esc(sl.find((x) => x.group === g).brand)}</span>${sl.filter((x) => x.group === g).map((x) => `<div class="sl-r ${x.key === S.qrProd ? 'on' : ''}"><button class="sl-n" data-act="qrPick" data-k="${esc(x.key)}" data-g="${esc(g)}" title="Xem mã QR"><b>${esc(x.name)}<i class="ck" title="Lượt bấm link trong 30 ngày">${x.clicks_30d || 0} lượt bấm</i></b><small>${esc(x.url)}</small></button><button class="icon-btn sm" data-act="copyText" data-text="${esc(x.url)}" title="Sao chép link ${esc(x.name)}" aria-label="Sao chép link ${esc(x.name)}">${ico('copy')}</button></div>`).join('')}</div>`).join('')}</div></div>` : '';
  const scripts = (S.lib.scripts || []).map((s) => `<div class="script"><b>${esc(s.title)}</b><p>${esc(s.body)}</p><button class="btn sm ghost" data-act="copyText" data-text="${esc(s.body)}">${ico('copy')}Sao chép</button></div>`).join('');
  const li = (k, t, sub, icon) => `<div class="item" data-act="go" data-k="${k}"><div class="av">${ico(icon)}</div><div class="mid"><b>${t}</b><span>${sub}</span></div></div>`;
  const ican = !S.today.portal || S.today.portal.ican;
  return `<div class="cols one-one"><div class="col">
      <div class="card"><div class="prof"><div class="pa">${avtHtml(me, 'xl')}</div><div class="t"><b>${esc(me.name)}</b>${idLines(me)}<div class="pc">${ico('phone')}<span>${esc(me.phone || 'Chưa có số điện thoại')}</span></div><div class="pc">${ico('mail')}<span>${esc(me.email || 'Chưa có email')}</span></div></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0">${stPill(me.status_layer)}${pill(me.province || 'Chưa có tỉnh thành', 'p-mut')}</div>
        <button class="btn ghost block" data-act="editProfile">${ico('edit')}Chỉnh sửa hồ sơ và ảnh đại diện</button></div>
      <div class="card"><h3>Mã QR và link của tôi</h3><div class="seg full"><button class="${S.qrTab === 'sell' ? 'on' : ''}" data-act="qrtab" data-k="sell">Bán hàng</button><button class="${S.qrTab === 'recruit' ? 'on' : ''}" data-act="qrtab" data-k="recruit">Tuyển dụng</button></div>
        ${picker}<div class="qr"><img alt="Mã QR" src="${esc(qrSrc)}">${prodNote}<div class="linkbox"><input readonly value="${esc(link)}" onclick="this.select()"></div>
        <div class="two" style="width:100%"><button class="btn ghost" data-act="copyText" data-text="${esc(link)}">${ico('copy')}Sao chép</button><button class="btn" data-act="share" data-text="${esc(link)}">${ico('share')}Chia sẻ</button></div></div></div>
      ${allLinks}
      <div class="card"><div class="list"><div class="item" data-act="goal"><div class="av">${ico('chart')}</div><div class="mid"><b>Mục tiêu hoa hồng tháng</b><span>${vnd(S.today.goal.target)}</span></div></div><div class="item" data-act="pw"><div class="av">${ico('user')}</div><div class="mid"><b>Đổi mật khẩu</b></div></div><div class="item" data-act="logout"><div class="av" style="background:var(--bad5);color:var(--bad)">${ico('logout')}</div><div class="mid"><b style="color:var(--bad)">Đăng xuất</b></div></div></div></div></div>
    <div class="col"><div class="card"><h3>Chiến dịch và tài nguyên</h3><div class="list">${li('campaigns', 'Chiến dịch', 'Theo thương hiệu, School Summit, Galaxy Elite Awards', 'megaphone')}${li('rates', 'Bảng hoa hồng', 'Tỉ lệ hoa hồng từng sản phẩm theo tháng', 'percent')}${li('resources', 'Tài nguyên nội dung', 'Nội dung tuyển sinh và tuyển dụng', 'book')}${li('notices', 'Thông báo từ Galaxy Education', 'Tin mới và thay đổi chính sách', 'bell')}</div></div>
      ${ican ? `<div class="card"><h3>ICAN Learning Platform</h3><div class="list">${li('icnew', 'Tạo mới tài khoản ICAN Learning', 'Đăng ký tài khoản học cho học viên', 'userplus')}${li('icaccounts', 'Kho tài khoản ICAN Learning', 'Danh sách tài khoản bạn đã tạo', 'folder')}${li('icstudy', 'Thông tin học tập', 'Tra cứu tiến độ học của học viên', 'study')}</div></div>` : ''}
      <div class="card"><h3>Kịch bản tư vấn</h3>${scripts || empty('Chưa có kịch bản')}</div></div></div>`;
}
// Thu nhỏ ảnh đại diện về 256x256 trước khi gửi (nhẹ, đúng định dạng)
function resizeAvatar(file) {
  return new Promise((ok, no) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return no(new Error('Chọn ảnh JPEG, PNG hoặc WebP'));
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => { const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'); const m = Math.min(img.width, img.height); x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); x.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, n, n); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85)); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('Không đọc được ảnh')); };
    img.src = url;
  });
}
function editProfile() {
  const me = S.today.me;
  sheet(`<h2>Chỉnh sửa hồ sơ<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <div class="avedit">${avtHtml(me, 'xl')}<div><div style="display:flex;gap:8px;flex-wrap:wrap"><label class="btn sm ghost" for="avf">${ico('camera')}Đổi ảnh</label>${me.avatar_url ? '<button type="button" class="btn sm line" data-act="rmAvatar">Xóa ảnh</button>' : ''}</div><input id="avf" type="file" accept="image/jpeg,image/png,image/webp" hidden><p class="mut" style="font-size:12px;margin:6px 0 0">Ảnh được cắt vuông và thu nhỏ tự động.</p></div></div>
    <form id="ef" style="display:grid;gap:14px">
      <div class="fld"><label>Họ tên</label><input value="${esc(me.name)}" disabled></div>
      <div class="two"><div class="fld"><label>Số điện thoại</label><input name="phone" type="tel" value="${esc(me.phone || '')}" required></div><div class="fld"><label>Email</label><input name="email" type="email" value="${esc(me.email || '')}" required></div></div>
      <div class="fld" id="epw" style="display:none"><label>Mật khẩu hiện tại (cần để đổi email hoặc số điện thoại)</label><input name="current_password" type="password" autocomplete="current-password"></div>
      <p class="mut" style="margin:0;font-size:12px">Email và số điện thoại dùng để đăng nhập nên cần nhập mật khẩu khi thay đổi. Muốn đổi họ tên, hãy liên hệ Agent Success.</p>
      <div class="err" id="ee"></div><button class="btn block" id="eb">Lưu thay đổi</button></form>`);
  const f = $('#ef'); const chg = () => { $('#epw').style.display = (f.phone.value.trim() !== (me.phone || '') || f.email.value.trim().toLowerCase() !== (me.email || '')) ? '' : 'none'; };
  f.phone.oninput = f.email.oninput = chg;
  $('#avf').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const data_url = await resizeAvatar(file); const r = await api('/me/avatar', { method: 'PUT', body: { data_url } }); S.today.me.avatar_url = r.avatar_url; toast('Đã cập nhật ảnh đại diện'); closeSheet(); shell(); editProfile(); }
    catch (er) { $('#ee').textContent = er.message; }
  };
  f.onsubmit = async (e) => {
    e.preventDefault(); $('#eb').disabled = true; $('#ee').textContent = '';
    try { const r = await api('/me', { method: 'PATCH', body: Object.fromEntries(new FormData(f)) }); Object.assign(S.today.me, { phone: r.phone, email: r.email }); closeSheet(); toast(r.changed ? 'Đã cập nhật hồ sơ' : 'Không có thay đổi'); shell(); }
    catch (er) { $('#ee').textContent = er.message; $('#eb').disabled = false; }
  };
}

/* ---------- Chiến dịch ---------- */
const dmy = (d) => (d ? d.split('-').reverse().join('/') : '');
const period = (c) => (c.date_start || c.date_end ? `${dmy(c.date_start) || '...'} đến ${dmy(c.date_end) || '...'}` : 'Chưa đặt thời gian');
const rateTxt = (r) => (r == null || r === '' ? 'N/A' : /^\d+(\.\d+)?$/.test(String(r)) ? r + '%' : String(r));
const CAMP_ST = { active: ['Đang chạy', 'p-ok'], upcoming: ['Sắp diễn ra', 'p-info'], ended: ['Đã kết thúc', 'p-mut'], paused: ['Tạm dừng', 'p-warn'] };
const allCamps = () => (S.camp ? [...S.camp.brands.flatMap((b) => b.campaigns), ...S.camp.other] : []);
const campCard = (c) => `<div class="card gcard click" data-act="campaign" data-id="${esc(c.id)}">
    <div class="gh">${c.logo_badge ? `<span class="badge-s">${esc(c.logo_badge)}</span>` : ''}${pill(...(CAMP_ST[c.status] || [c.status, 'p-mut']))}</div>
    <h3 style="margin:10px 0 4px;font-size:16px">${esc(c.name)}</h3><p class="mut">${esc(c.product_name || '')}</p>
    <div class="list" style="margin-top:8px"><div class="item plain" style="padding:6px 0"><div class="mid kv"><span>Đối tượng</span><b>${esc(c.target_audience || 'Chưa cập nhật')}</b></div></div>
      <div class="item plain" style="padding:6px 0"><div class="mid kv"><span>Thời gian</span><b>${esc(period(c))}</b></div><div class="end kv"><span>Hoa hồng</span><b>${esc(c.commission_bonus && c.commission_rate === '' ? 'Có thưởng thêm' : rateTxt(c.commission_rate))}</b></div></div></div></div>`;
async function vCampaigns() {
  S.camp = await load('camp2', '/campaigns'); const C = S.camp;
  if (S.campBrand) {
    const b = C.brands.find((x) => x.group === S.campBrand);
    if (b && b.campaigns.length) return `<div class="toolbar"><button class="btn line sm" data-act="campBrand" data-k="">${ico('back')}Tất cả chiến dịch</button><span class="pill p-info">${b.campaigns.length} chiến dịch đang diễn ra</span></div>
      <div class="bh t-${esc(b.group)}">${brandMark(b.group, 'sm', b.label)}<div><b>Chiến dịch ${esc(b.label)}</b><span>Hoa hồng, thưởng và tài liệu của từng chiến dịch</span></div></div><div class="gal">${b.campaigns.map(campCard).join('')}</div>`;
    S.campBrand = '';
  }
  const tile = (b) => `<button class="tileb t-${esc(b.group)}" data-act="campBrand" data-k="${esc(b.group)}">${brandMark(b.group, '', b.label)}<b>${esc(b.label)}</b><small>${b.campaigns.length ? b.campaigns.length + ' chiến dịch đang diễn ra' : 'Chưa có chiến dịch'}</small><i class="arr">${ico('chev')}</i></button>`;
  const sp = [];
  if (C.school_summit) sp.push(`<button class="tileb wide t-summit" data-act="summit"><span class="mono">${ico('school')}</span><b>${esc(C.school_summit.title)}</b><small>${esc(C.school_summit.description || 'Mở trang School Summit')}</small><i class="arr">${ico('ext')}</i></button>`);
  if (C.elite) sp.push(`<button class="tileb wide t-elite" data-act="elite"><span class="mono">${ico('award')}</span><b>${esc(C.elite.title)}</b><small>${C.elite.awards.length ? C.elite.awards.length + ' chương trình thi đua thưởng Quý và thưởng Kỳ' : esc(C.elite.description || 'Chương trình thi đua')}</small><i class="arr">${ico('chev')}</i></button>`);
  return `<div class="sech">Theo thương hiệu</div><div class="tiles-b">${C.brands.map(tile).join('')}</div>
    ${sp.length ? `<div class="sech">Chương trình đặc biệt</div><div class="tiles-b two">${sp.join('')}</div>` : ''}
    ${C.other.length ? `<div class="sech">Chiến dịch khác</div><div class="gal">${C.other.map(campCard).join('')}</div>` : ''}`;
}
function emptyBrandPop(label) {
  sheet(`<div class="pop"><div class="pic">${ico('megaphone')}</div><h2 style="justify-content:center">Hiện chưa có chiến dịch nào diễn ra</h2><p class="mut" style="margin:0">Thương hiệu ${esc(label)} chưa có chiến dịch đang chạy. Khi Galaxy Education triển khai chiến dịch mới, bạn sẽ thấy ngay tại đây và nhận thông báo.</p><button class="btn block" data-act="close">Đã hiểu</button></div>`, { pop: true });
}
function eliteSheet() {
  const E = S.camp && S.camp.elite; if (!E) return;
  const list = E.awards.filter((a) => a.type === S.eliteTab);
  const cnt = (t) => E.awards.filter((a) => a.type === t).length;
  const row = (l, v) => (v ? `<div class="aw-r"><span>${l}</span><p>${esc(v)}</p></div>` : '');
  sheet(`<h2>${esc(E.title)}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>${E.description ? `<p class="mut" style="margin:0">${esc(E.description)}</p>` : ''}
    <div class="seg full"><button class="${S.eliteTab === 'quarter' ? 'on' : ''}" data-act="eliteTab" data-k="quarter">Thưởng Quý (${cnt('quarter')})</button><button class="${S.eliteTab === 'period' ? 'on' : ''}" data-act="eliteTab" data-k="period">Thưởng Kỳ (${cnt('period')})</button></div>
    ${list.length ? list.map((a) => `<div class="award"><div class="aw-h"><span class="mono">${ico('award')}</span><div><b>${esc(a.title)}</b><span>${esc([a.period_label, a.date_start || a.date_end ? period(a) : ''].filter(Boolean).join(', '))}</span></div></div>${a.description ? `<p class="aw-d">${esc(a.description)}</p>` : ''}${a.rewards ? `<div class="aw-b"><span>Phần thưởng</span><p>${esc(a.rewards)}</p></div>` : ''}${row('Điều kiện', a.conditions)}</div>`).join('') : empty('Chưa có chương trình ' + (S.eliteTab === 'quarter' ? 'thưởng Quý' : 'thưởng Kỳ') + ' nào được cập nhật')}`, { wide: true });
}
function campaignSheet(id) {
  const c = allCamps().find((x) => x.id === id); if (!c) return;
  const row = (l, v) => (v ? `<div class="item plain"><div class="mid kv"><span>${l}</span><b style="font-weight:600">${esc(v)}</b></div></div>` : '');
  const code = c.gift_code || c.partner_code || ''; const me = S.today.me;
  sheet(`<h2>${esc(c.name)}<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <div style="display:flex;gap:8px;align-items:center">${pill(...(CAMP_ST[c.status] || [c.status, 'p-mut']))}<span class="mut">${esc(c.brand_label)}${c.date_start || c.date_end ? ', ' + esc(period(c)) : ''}</span></div>
    ${c.description ? `<p style="margin:0;color:var(--ink2);font-size:14px">${esc(c.description)}</p>` : ''}
    <div class="card" style="background:#fafbfd;box-shadow:none"><div class="list">${row('Sản phẩm', c.product_name)}${row('Đối tượng', c.target_audience)}${row('Hình thức học', c.study_format)}${row('Khu vực', c.region)}${row('Tỉ lệ hoa hồng', c.commission_rate === '' ? '' : rateTxt(c.commission_rate))}${row('Thưởng', c.commission_bonus)}${row('Thưởng xếp hạng', c.rank_bonus)}${code ? row('Mã chiến dịch', code) : ''}</div></div>
    ${c.link_template ? `<div class="fld"><label>Link chiến dịch</label><div class="linkbox"><input readonly value="${esc(c.link_template)}" onclick="this.select()"></div></div><div class="two"><button class="btn ghost" data-act="copyText" data-text="${esc(c.link_template)}">${ico('copy')}Sao chép link</button><button class="btn" data-act="share" data-text="${esc(c.link_template)}">${ico('share')}Chia sẻ</button></div>` : ''}
    <p class="mut" style="margin:0;font-size:12px">Mã Đại sứ của bạn: ${esc(me.code)}. Hãy nhập mã này khi khách đăng ký để đơn được ghi nhận.</p>`);
}

/* ---------- Tài nguyên nội dung: Tuyển sinh (theo thương hiệu) và Tuyển dụng ---------- */
const CAT = { article: 'Bài viết', social_post: 'Bài đăng mạng xã hội', video: 'Video', image: 'Hình ảnh', document: 'Tài liệu', other: 'Khác' };
const TARGET = { student: 'Học sinh', worker: 'Người đi làm', parent: 'Phụ huynh', teacher: 'Thầy cô', all: 'Mọi đối tượng' };
const plain = (h) => { const d = new DOMParser().parseFromString(String(h || ''), 'text/html'); d.querySelectorAll('p,li,br,h1,h2,h3').forEach((n) => n.append('\n')); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); };
const contentCard = (x) => { const txt = plain(x.content_html); return `<div class="card gcard">
    <div class="gh">${pill(CAT[x.category] || x.category, 'p-info')}${x.target ? pill(TARGET[x.target] || x.target, 'p-mut') : ''}</div>
    <h3 style="margin:10px 0 4px;font-size:15px;line-height:1.35">${esc(x.title)}</h3>${x.campaign_name ? `<p class="mut" style="font-size:12px;margin:0 0 8px">${esc(x.campaign_name)}</p>` : '<div style="height:6px"></div>'}
    ${x.image_url ? `<img class="gimg" src="${esc(x.image_url)}" alt="" loading="lazy">` : ''}
    <p class="gtxt">${esc(txt.length > 220 ? txt.slice(0, 220) + '...' : txt)}</p>
    <div class="two"><button class="btn sm ghost" data-act="copyContent" data-id="${esc(x.id)}">${ico('copy')}Sao chép</button><button class="btn sm" data-act="shareContent" data-id="${esc(x.id)}">${ico('share')}Chia sẻ</button></div></div>`; };
async function vResources() {
  S.res = await load('contents2', '/contents'); const R = S.res; const q = S.resQ.trim().toLowerCase();
  const match = (x) => (!S.resCat || x.category === S.resCat) && (!q || (x.title + ' ' + plain(x.content_html)).toLowerCase().includes(q));
  const cnt = (sec) => R.items.filter((x) => x.section === sec).length;
  const seg = `<div class="seg"><button class="${S.resSection === 'admissions' ? 'on' : ''}" data-act="ressec" data-k="admissions">Tuyển sinh (${cnt('admissions')})</button><button class="${S.resSection === 'recruitment' ? 'on' : ''}" data-act="ressec" data-k="recruitment">Tuyển dụng (${cnt('recruitment')})</button></div>`;
  const inSec = R.items.filter((x) => x.section === S.resSection);
  const cats = [['', 'Tất cả'], ...Object.entries(CAT).filter(([k]) => inSec.some((x) => x.category === k))].map(([k, l]) => `<button class="${S.resCat === k ? 'on' : ''}" data-act="rescat" data-k="${k}">${l}</button>`).join('');
  const bar = `<div class="toolbar">${seg}<input class="sel srch" type="search" placeholder="Tìm theo tiêu đề hoặc nội dung" value="${esc(S.resQ)}" data-act-change="resq"></div><div class="chips">${cats}</div>`;
  if (S.resSection === 'recruitment') {
    const list = inSec.filter(match);
    return bar + `<div class="bh t-recruit"><span class="mono">${ico('users')}</span><div><b>Nội dung tuyển dụng Đại sứ</b><span>Khi sao chép hoặc chia sẻ, link tuyển dụng của bạn được gắn kèm để người đăng ký được ghi nhận vào đội của bạn</span></div></div>
      ${list.length ? `<div class="gal">${list.map(contentCard).join('')}</div>` : `<div class="card">${empty('Chưa có nội dung tuyển dụng phù hợp')}</div>`}`;
  }
  const groups = [...R.brands, ...(inSec.some((x) => !x.brand) ? [{ group: '', label: 'Nội dung chung' }] : [])];
  return bar + groups.map((g) => {
    const all = inSec.filter((x) => (x.brand || '') === g.group); const list = all.filter(match);
    return `<details class="bsec t-${esc(g.group || 'general')}" open><summary>${brandMark(g.group, 'sm', g.label)}<b>${esc(g.label)}</b><span class="pill p-mut">${list.length} nội dung</span><i class="arr">${ico('chev')}</i></summary>
      ${list.length ? `<div class="gal">${list.map(contentCard).join('')}</div>` : empty(all.length ? 'Không có nội dung khớp bộ lọc' : 'Chưa có nội dung cho ' + g.label)}</details>`;
  }).join('');
}
const contentText = (id) => {
  const x = ((S.res && S.res.items) || []).find((c) => c.id === id); if (!x) return ''; const me = S.today.me;
  return x.section === 'recruitment' ? `${x.title}\n\n${plain(x.content_html)}\n\nĐăng ký làm Đại sứ qua link của mình: ${me.recruit_link}` : `${x.title}\n\n${plain(x.content_html)}\n\nĐăng ký qua link của mình: ${me.affiliate_link}\nMã Đại sứ: ${me.code}`;
};

/* ---------- Thông báo từ Galaxy Education ---------- */
const NGROUP = { broadcast: 'galaxy', order_due: 'order', first_sale: 'order', downline_joined: 'team', team_builder: 'team', agent: 'team', new_agent: 'team', welcome: 'galaxy', new_lead_l0: 'cust', new_prospect: 'cust', contact: 'cust', contact_stale: 'cust', contact_expiring: 'cust', contact_expired: 'cust' };
const NFILTER = [['', 'Tất cả'], ['unread', 'Chưa đọc'], ['galaxy', 'Từ Galaxy'], ['order', 'Đơn hàng'], ['team', 'Đội nhóm'], ['cust', 'Khách hàng và contact']];
async function setRead(ids, read) {
  try {
    await api(read ? '/notifications/read' : '/notifications/unread', { method: 'POST', body: ids ? { ids } : {} });
    (S.notices || []).forEach((n) => { if (!ids || ids.includes(n.id)) n.read = read; });
    if (S.notices) { cset('notifs', S.notices); S.today.notifications.unread = S.notices.filter((n) => !n.read).length; } else if (!read) S.today.notifications.unread += ids ? ids.length : 0; else S.today.notifications.unread = 0;
    const y = window.scrollY; const sh = $('.sheet'); const open = !!sh; shell(); window.scrollTo(0, y); if (open && S.sheetKind === 'notifs') notifSheet();
  } catch (e) { if (e.status !== 401) toast(e.message); }
}
async function vNotices() {
  const list = await load('notifs', '/notifications'); S.notices = list;
  const shown = list.filter((n) => (S.noticeFilter === 'unread' ? !n.read : !S.noticeFilter || (NGROUP[n.type] || 'galaxy') === S.noticeFilter));
  const unread = list.filter((n) => !n.read).length;
  const chips = NFILTER.map(([k, l]) => `<button class="${S.noticeFilter === k ? 'on' : ''}" data-act="nfilter" data-k="${k}">${l}${k === 'unread' && unread ? ` (${unread})` : ''}</button>`).join('');
  return `<div class="toolbar"><div class="chips">${chips}</div><button class="btn sm ${unread ? '' : 'line'}" data-act="readAll" ${unread ? '' : 'disabled'}>${ico('check')}Đã đọc tất cả</button></div>
    <div class="card">${shown.length ? `<div class="list">${shown.map((n) => `<div class="item plain nt2 ${n.read ? '' : 'unread'}"><div class="av">${ico(NGROUP[n.type] === 'order' ? 'wallet' : NGROUP[n.type] === 'team' ? 'users' : NGROUP[n.type] === 'cust' ? 'contact' : 'bell')}</div><div class="mid"><b>${esc(n.title)}</b><span style="color:var(--ink2);font-size:13px">${esc(n.body)}</span><span>${fmt(n.created_at)}</span></div><div class="end">${n.read ? '' : pill('Mới', 'p-info') + '<br>'}<button class="lnk" data-act="toggleRead" data-id="${esc(n.id)}" data-r="${n.read ? 0 : 1}">${n.read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}</button></div></div>`).join('')}</div>` : empty(S.noticeFilter === 'unread' ? 'Bạn đã đọc hết thông báo' : 'Chưa có thông báo')}</div>`;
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
  S.notices = list; const unread = list.filter((n) => !n.read).length;
  sheet(`<h2>Thông báo<button class="x" data-act="close" aria-label="Đóng">✕</button></h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm ${unread ? '' : 'line'}" data-act="readAll" ${unread ? '' : 'disabled'}>${ico('check')}Đã đọc tất cả</button><button class="btn sm line" data-act="allNotices">Xem trang thông báo</button></div>
    ${list.length ? list.slice(0, 30).map((n) => `<div class="nt ${n.read ? '' : 'unread'}"><b>${esc(n.title)}</b>${esc(n.body)}<span>${fmt(n.created_at)}</span><button class="lnk" data-act="toggleRead" data-id="${esc(n.id)}" data-r="${n.read ? 0 : 1}">${n.read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}</button></div>`).join('') : empty('Chưa có thông báo')}`);
  S.sheetKind = 'notifs';
}
/* ---------- Bảng hoa hồng ---------- */
const periodTxt = (p) => (p ? `tháng ${p.slice(5)}/${p.slice(0, 4)}` : '');
async function vRates() {
  S.catalog = S.catalog && S.catalog.base_rate !== undefined ? S.catalog : await load('catalog2', '/catalog'); const C = S.catalog;
  const base = C.base_rate; const pr = periodTxt(C.period);
  const groups = {}; C.lines.forEach((l) => (groups[l.group] = groups[l.group] || []).push(l));
  const names = { funix: 'FUNIX', hocmai: 'HOCMAI', icanconnect: 'ICAN' };
  const num = (v) => (v == null ? '<span class="na">N/A</span>' : String(v).replace('.', ','));
  const rows = Object.entries(groups).map(([g, ls]) => `<tr class="gr t-${esc(g)}"><td colspan="5">${brandMark(g, 'xs', names[g] || g)}<span class="gn">${esc(names[g] || g)}</span></td></tr>` + ls.map((l) => `<tr><td class="nm"><b>${esc(l.name)}</b><span>${esc(l.category || '')}</span></td><td class="only-d2">${esc(l.form || '')}</td><td class="r">${l.rate == null ? '<span class="na">N/A</span>' : base + '%'}</td><td class="r">${num(l.coef)}</td><td class="r cur">${l.rate == null ? '<span class="na">N/A</span>' : '<b>' + l.rate + '%</b>'}</td></tr>`).join('')).join('');
  return `<div class="kpis three"><div class="kpi"><div class="l"><i>${ico('percent')}</i>%DSC cố định</div><div class="v">${base != null ? base + '%' : 'N/A'}</div><div class="s">Tỉ lệ nền của Đại sứ Giáo dục</div></div>
      <div class="kpi"><div class="l"><i class="o">${ico('chart')}</i>Kỳ hiện tại</div><div class="v" style="font-size:20px">${esc(pr ? pr.replace('tháng', 'Tháng') : 'Chưa có')}</div><div class="s">Hệ số sản phẩm bán mới</div></div>
      <div class="kpi hl"><div class="l"><i class="g">${ico('cash')}</i>%DSC tháng hiện tại</div><div class="v" style="font-size:20px">Cố định x Hệ số</div><div class="s">Tỉ lệ thực nhận trên giá trị đơn</div></div></div>
    <div class="card flush"><div style="overflow-x:auto"><table class="tbl rates"><thead><tr><th>Sản phẩm</th><th class="only-d2">Hình thức</th><th class="r">%DSC cố định</th><th class="r">Hệ số tháng hiện tại</th><th class="r cur">%DSC tháng hiện tại</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <p class="mut" style="margin:0;font-size:12px">${esc(C.note || 'Hoa hồng bằng giá trị đơn nhân với %DSC tháng hiện tại của sản phẩm.')} Số liệu tạm tính, đối soát vào cuối kỳ.</p>`;
}

/* ---------- ICAN Learning Platform ---------- */
const PROVINCES = ['Hà Nội', 'TP. Hồ Chí Minh', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ', 'Huế', 'Lai Châu', 'Điện Biên', 'Sơn La', 'Lạng Sơn', 'Quảng Ninh', 'Thanh Hóa', 'Nghệ An', 'Hà Tĩnh', 'Cao Bằng', 'Tuyên Quang', 'Lào Cai', 'Thái Nguyên', 'Phú Thọ', 'Bắc Ninh', 'Hưng Yên', 'Ninh Bình', 'Quảng Trị', 'Quảng Ngãi', 'Gia Lai', 'Khánh Hòa', 'Lâm Đồng', 'Đắk Lắk', 'Đồng Nai', 'Tây Ninh', 'Vĩnh Long', 'Đồng Tháp', 'Cà Mau', 'An Giang'];
const CODES = ['+84', '+1', '+44', '+61', '+65', '+81', '+82', '+33', '+49'];
const req = '<i class="rq">*</i>';
const pwField = (name, label, id) => `<div class="fld"><label>${label} ${req}</label><div class="pw"><input name="${name}" id="${id}" type="password" autocomplete="new-password" required><button type="button" class="eye" data-act="eye" data-t="${id}" aria-label="Hiện mật khẩu">${ico('eye')}</button></div></div>`;
const phoneField = (name, codeName, label) => `<div class="fld"><label>${label} ${req}</label><div class="ph"><select name="${codeName}">${CODES.map((c) => `<option>${c}</option>`).join('')}</select><input name="${name}" type="tel" inputmode="tel" required></div></div>`;
function vIcNew() {
  return `<form id="icf" autocomplete="off" novalidate><div class="notice">${ico('info')}<span>Tài khoản được ghi nhận trên AMS. Hệ thống đang ở chế độ giả lập nên chưa đồng bộ sang ICAN Learning, mật khẩu không được lưu lại.</span></div>
    <div class="card"><h3>Hồ sơ cá nhân</h3><div class="fgrid">
      <div class="fld"><label>Tên ${req}</label><input name="first_name" required></div><div class="fld"><label>Họ ${req}</label><input name="last_name" required></div>
      <div class="fld"><label>Ngày sinh ${req}</label><input name="dob" type="date" max="${new Date().toISOString().slice(0, 10)}" required></div>
      <div class="fld"><label>Giới tính ${req}</label><select name="gender" required><option value="">Chọn giới tính</option><option>Nam</option><option>Nữ</option><option>Khác</option></select></div>
      <div class="fld"><label>Email ${req}</label><input name="email" type="email" required></div>${phoneField('phone', 'phone_code', 'Số điện thoại')}
      ${pwField('password', 'Mật khẩu', 'icpw1')}${pwField('password2', 'Xác nhận mật khẩu', 'icpw2')}</div></div>
    <div class="cols one-one"><div class="card"><h3>Địa chỉ</h3><div class="fgrid one"><div class="fld"><label>Tỉnh / Thành phố ${req}</label><input name="province" list="provs" required placeholder="Chọn hoặc nhập"><datalist id="provs">${PROVINCES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div><div class="fld"><label>Địa chỉ</label><textarea name="address" rows="3"></textarea></div></div></div>
      <div class="card"><h3>Người đại diện</h3><div class="fgrid one"><div class="fld"><label>Tên người đại diện ${req}</label><input name="rep_name" required></div><div class="fld"><label>Email người đại diện ${req}</label><input name="rep_email" type="email" required></div>${phoneField('rep_phone', 'rep_phone_code', 'Số điện thoại người đại diện')}</div></div></div>
    <div class="err" id="ice"></div><div class="actions"><button type="reset" class="btn line">Cài lại</button><button class="btn" id="icb">Đăng ký tài khoản</button></div></form>`;
}
function bindIcNew() {
  const f = $('#icf'); if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault(); $('#ice').textContent = ''; const b = Object.fromEntries(new FormData(f));
    const miss = [...f.querySelectorAll('[required]')].find((i) => !String(i.value).trim()); if (miss) { miss.focus(); return ($('#ice').textContent = 'Vui lòng nhập đủ các trường có dấu *'); }
    $('#icb').disabled = true;
    try { const a = await api('/ican/accounts', { method: 'POST', body: b }); f.reset(); S.icPage = 1; sheet(`<div class="pop"><div class="pic ok">${ico('check')}</div><h2 style="justify-content:center">Đã tạo tài khoản ICAN Learning</h2><p class="mut" style="margin:0">Tài khoản <b>${esc(a.username)}</b> của học viên ${esc(a.full_name)} đã được ghi nhận. Học viên đăng nhập bằng email và mật khẩu vừa đặt.</p><div class="two"><button class="btn line" data-act="close">Tạo tiếp</button><button class="btn" data-act="go" data-k="icaccounts">Xem kho tài khoản</button></div></div>`, { pop: true }); }
    catch (er) { if (er.status !== 401) $('#ice').textContent = er.message; }
    finally { const x = $('#icb'); if (x) x.disabled = false; }
  };
}
async function vIcAccounts() {
  const F = S.icF; const qs = new URLSearchParams({ page: S.icPage, size: S.icSize, ...Object.fromEntries(Object.entries(F).filter(([, v]) => v)) }).toString();
  const d = await load('icacc', '/ican/accounts?' + qs);
  const from = d.total ? (d.page - 1) * d.size + 1 : 0, to = Math.min(d.total, d.page * d.size);
  const rowsD = d.items.map((x) => `<tr><td><b>${esc(x.username)}</b></td><td>${esc(x.full_name)}</td><td>${esc(x.phone_code)}</td><td>${esc(x.phone)}</td><td>${esc(x.email)}</td><td>${dmy(x.dob)}</td><td>${esc(x.rep_name)}</td></tr>`).join('');
  const rowsM = d.items.map((x) => `<div class="item plain"><div class="av">${esc(initials(x.full_name))}</div><div class="mid"><b>${esc(x.full_name)}</b><span>Tài khoản: ${esc(x.username)}</span><span>${esc(x.phone_code)} ${esc(x.phone)}</span><span>Người đại diện: ${esc(x.rep_name)}</span></div><div class="end">${dmy(x.dob)}</div></div>`).join('');
  const links = Object.entries(d.product_links).map(([k, p]) => `<button class="plink pl-${k}" data-act="icLink" data-url="${esc(p.url)}">${esc(p.label)}${ico('ext')}</button>`).join('');
  const inp = (k, l) => `<div class="fld"><label>${l}</label><input data-f="${k}" value="${esc(F[k])}" placeholder="Nhập ${l.toLowerCase()}"></div>`;
  return `<div class="card"><div class="head" style="margin:-16px -16px 14px"><h3>Tìm kiếm</h3><button class="btn sm line" data-act="icToggle">${S.icOpen ? 'Thu gọn' : 'Mở rộng'}</button></div>
      <div class="${S.icOpen ? '' : 'hide'}"><div class="fgrid">${inp('name', 'Tên học viên')}${inp('email', 'Email')}${inp('phone', 'Số điện thoại')}${inp('username', 'Tài khoản')}</div>
      <div class="actions"><button class="btn line" data-act="icReset">Cài lại</button><button class="btn" data-act="icApply">Áp dụng</button></div></div></div>
    <div class="card flush">${d.total ? `<table class="tbl only-d"><thead><tr><th>Tài khoản ICAN Learning</th><th>Họ và tên</th><th>Mã vùng</th><th>Số điện thoại</th><th>Email</th><th>Ngày sinh</th><th>Người đại diện</th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div>` : empty('Không có dữ liệu. Tạo tài khoản mới ở mục Tạo mới tài khoản.')}
      <div class="pager"><span>Dòng trên trang</span><select class="sel" data-act-change="icsize">${[5, 10, 20, 50].map((n) => `<option ${S.icSize === n ? 'selected' : ''}>${n}</option>`).join('')}</select><span>${from}-${to} của ${d.total}</span><button class="icon-btn" data-act="icPrev" ${d.page <= 1 ? 'disabled' : ''} aria-label="Trang trước">${ico('back')}</button><button class="icon-btn" data-act="icNext" ${d.page >= d.pages ? 'disabled' : ''} aria-label="Trang sau">${ico('chev')}</button></div></div>
    <div class="card"><h3>Đăng nhập mua khóa học hoặc học tập theo sản phẩm</h3><div class="plinks">${links}</div></div>`;
}
async function vIcStudy() {
  const d = await load('icstudy', '/ican/study');
  if (!d.items.length) return `<div class="card narrow"><h3 style="justify-content:center;font-size:18px">Tra cứu học tập ICAN</h3><div class="redbox">Chưa có học viên nào được gán cho đại sứ này.</div><button class="btn line" data-act="go" data-k="icnew" style="margin:14px auto 0;display:flex">${ico('plus')}Tạo tài khoản học viên</button></div>`;
  const st = (l) => (l ? pill(l.status || 'Đang học', 'p-ok') : pill('Chưa đồng bộ', 'p-mut'));
  const rowsD = d.items.map((x) => `<tr><td class="nm"><b>${esc(x.full_name)}</b><span>${esc(x.username)}</span></td><td>${x.learning ? esc(x.learning.course || '') : '<span class="mut">Chưa có dữ liệu</span>'}</td><td style="min-width:140px">${x.learning ? `<div class="bar"><i style="width:${+x.learning.progress || 0}%"></i></div><span class="mut" style="font-size:12px">${+x.learning.progress || 0}%</span>` : '<span class="mut">Chưa có dữ liệu</span>'}</td><td>${x.learning && x.learning.last_active ? fday(x.learning.last_active) : '<span class="mut">Chưa có dữ liệu</span>'}</td><td>${st(x.learning)}</td></tr>`).join('');
  const rowsM = d.items.map((x) => `<div class="item plain"><div class="av">${esc(initials(x.full_name))}</div><div class="mid"><b>${esc(x.full_name)}</b><span>${esc(x.username)}</span><span>${x.learning ? esc(x.learning.course || '') + ', ' + (+x.learning.progress || 0) + '%' : 'Chưa có dữ liệu học tập'}</span></div><div class="end">${st(x.learning)}</div></div>`).join('');
  return `<div class="notice">${ico('info')}<span>Dữ liệu học tập sẽ tự cập nhật khi AMS được kết nối với ICAN Learning Platform. Hiện chưa có dữ liệu đồng bộ.</span></div>
    <div class="card flush"><div class="head"><h3>Học viên của tôi</h3><span class="pill p-info">${d.items.length} học viên</span></div><table class="tbl only-d"><thead><tr><th>Học viên</th><th>Khóa học</th><th>Tiến độ</th><th>Học gần nhất</th><th>Trạng thái</th></tr></thead><tbody>${rowsD}</tbody></table><div class="list only-m" style="padding:4px 16px">${rowsM}</div></div>`;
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
  closeSheet();
  if (k === 'rank') { S.tab = 'team'; S.teamTab = 'rank'; } else if (k === 'team') { S.tab = 'team'; S.teamTab = 'team'; } else if (V[k]) { S.tab = k; if (k === 'campaigns') S.campBrand = ''; } else return;
  history.replaceState(null, '', '#' + (k === 'rank' ? 'rank' : S.tab)); shell(); window.scrollTo(0, 0);
}
const acts = {
  go: (el) => go(el.dataset.k),
  grp: (el) => { const g = el.closest('.ng'), c = g.classList.toggle('closed'); el.setAttribute('aria-expanded', String(!c)); uiSet({ closed: { ...(uiGet().closed || {}), [el.dataset.g]: c } }); },
  rail: () => { const r = $('.shell').classList.toggle('rail'); uiSet({ rail: r }); },
  ofilter: (el) => { S.orderFilter = el.dataset.k; view(); },
  order: async (el) => { if (!S.orders) { try { S.orders = await load('orders_', '/orders?size=100'); } catch (e) { return toast(e.message); } } orderSheet(el.dataset.id); },
  rates: () => go('rates'), newOrder, addContact, addProspect, goal: goalSheet, pw: () => pwSheet(false), notifs: notifSheet, close: closeSheet, editProfile,
  eye: (el) => { const i = document.getElementById(el.dataset.t); if (i) i.type = i.type === 'password' ? 'text' : 'password'; },
  rmAvatar: async () => { try { await api('/me/avatar', { method: 'DELETE' }); S.today.me.avatar_url = null; toast('Đã xóa ảnh đại diện'); closeSheet(); shell(); } catch (e) { toast(e.message); } },
  ranktab: (el) => { S.rankTab = el.dataset.k; view(); },
  ressec: (el) => { S.resSection = el.dataset.k; S.resCat = ''; view(); },
  campBrand: (el) => { const k = el.dataset.k; if (!k) { S.campBrand = ''; return view(); } const b = S.camp.brands.find((x) => x.group === k); if (!b || !b.campaigns.length) return emptyBrandPop(b ? b.label : ''); S.campBrand = k; view(); window.scrollTo(0, 0); },
  summit: () => { const u = S.camp && S.camp.school_summit && S.camp.school_summit.url; if (u) window.open(u, '_blank', 'noopener'); else toast('Chưa có link School Summit'); },
  elite: eliteSheet,
  eliteTab: (el) => { S.eliteTab = el.dataset.k; eliteSheet(); },
  readAll: () => setRead(null, true),
  toggleRead: (el) => setRead([el.dataset.id], el.dataset.r === '1'),
  allNotices: () => { closeSheet(); go('notices'); },
  icLink: (el) => { if (el.dataset.url) window.open(el.dataset.url, '_blank', 'noopener'); else toast('Admin chưa cấu hình link cho sản phẩm này'); },
  icToggle: () => { S.icOpen = !S.icOpen; view(); },
  icReset: () => { S.icF = { name: '', email: '', phone: '', username: '' }; S.icPage = 1; view(); },
  icApply: () => { document.querySelectorAll('[data-f]').forEach((i) => { S.icF[i.dataset.f] = i.value.trim(); }); S.icPage = 1; view(); },
  icPrev: () => { S.icPage = Math.max(1, S.icPage - 1); view(); },
  icNext: () => { S.icPage++; view(); },
  scope: (el) => { S.scope = el.dataset.k; view(); },
  ctab: (el) => { S.cTab = el.dataset.k; view(); },
  nfilter: (el) => { S.noticeFilter = el.dataset.k; view(); },
  rescat: (el) => { S.resCat = el.dataset.k; view(); },
  campaign: (el) => campaignSheet(el.dataset.id),
  copyContent: (el) => copy(contentText(el.dataset.id)),
  shareContent: (el) => shareText(contentText(el.dataset.id)),
  teamtab: (el) => { S.teamTab = el.dataset.k; shell(); },
  qrtab: (el) => { S.qrTab = el.dataset.k; view(); },
  qrBrand: (el) => { S.qrBrand = el.dataset.k; S.qrProd = ''; view(); },
  qrProd: (el) => { S.qrProd = el.dataset.k; view(); },
  qrPick: (el) => { S.qrBrand = el.dataset.g; S.qrProd = el.dataset.k; S.qrTab = 'sell'; view().then(() => { const q = $('.qr'); if (q) q.closest('.card').scrollIntoView({ behavior: 'smooth', block: 'center' }); }); },
  copyText: (el) => copy(el.dataset.text), share: (el) => share(el.dataset.text),
  invite: () => share(S.today.me.recruit_link),
  logout: async () => { try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } wipe(); S.catalog = S.lib = S.orders = S.team = S.contacts = S.camp = S.res = S.notices = null; S.campBrand = ''; showLogin(); },
  completeDeposit: async (el) => {
    if (!confirm('Xác nhận khách đã thanh toán phần còn lại?')) return; el.disabled = true;
    try { await api(`/orders/${el.dataset.id}/complete-deposit`, { method: 'POST', body: {} }); closeSheet(); toast('Đã hoàn thiện cọc'); S.orders = null; await refresh(); } catch (e) { toast(e.message); el.disabled = false; }
  },
};
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && acts[el.dataset.act]) { if (el.tagName === 'A') return; e.preventDefault(); acts[el.dataset.act](el); } });
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-act-change]'); if (!el) return; const k = el.dataset.actChange;
  if (k === 'obrand') { S.orderBrand = el.value; return view(); }
  if (k === 'resq') { S.resQ = el.value; return view(); }
  if (k === 'rankmonth') { S.rankMonth = el.value; return view(); }
  if (k === 'icsize') { S.icSize = +el.value; S.icPage = 1; return view(); }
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
