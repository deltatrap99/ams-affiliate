// Cổng Đại sứ: cấu hình hiển thị (chiến dịch, School Summit, Galaxy Elite Awards), tài nguyên nội dung theo mục,
// hồ sơ đại sứ (ảnh đại diện, SĐT, email) và ICAN Learning Platform (tạo, kho tài khoản, thông tin học tập).
const fs = require('fs');
const path = require('path');
const store = require('./store');
const cfg = require('./config');
const { verifyPassword } = require('./auth');

const err = (status, message) => Object.assign(new Error(message), { status });
const GROUPS = cfg.PRODUCT_GROUPS;
const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);

/* ---------- Cấu hình cổng (admin chỉnh trong trang Cổng Đại sứ) ---------- */
const ICAN_PRODUCTS = [['speakwell', 'SpeakWell'], ['easyspeak', 'Easy SPEAK'], ['easyielts', 'Easy IELTS'], ['easypass', 'Easy PASS']];
const PORTAL_DEFAULT = {
  school_summit: { visible: true, title: 'School Summit', description: 'Sự kiện School Summit dành cho Đại sứ Giáo dục', url: 'https://ams.hocmai.com/schoolsummit' },
  elite: { visible: true, title: 'Galaxy Elite Awards', description: 'Chương trình thi đua thưởng Quý và thưởng Kỳ dành cho Đại sứ Giáo dục' },
  ican_learning: { visible: true, product_links: Object.fromEntries(ICAN_PRODUCTS.map(([k]) => [k, ''])) },
};
// Link bán hàng (tuyển sinh) theo từng sản phẩm, cùng danh sách sản phẩm với Bảng hoa hồng
const cs = require('./catalog-seed');
const slug = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SALES_PRODUCTS = cs.FAMILIES.flatMap(([group, list]) => list.map((name) => ({ key: slug(name), group, brand: GROUPS[group], name })));
const SALES_DEFAULT = { ref_param: 'ref', utm: true, products: Object.fromEntries(SALES_PRODUCTS.map((p) => [p.key, { url: '', visible: true }])) };
const crypto = require('crypto');
function salesConfig(s) {
  const c = s || {}; const products = {};
  for (const p of SALES_PRODUCTS) products[p.key] = { ...SALES_DEFAULT.products[p.key], ...((c.products || {})[p.key] || {}) };
  return { ref_param: c.ref_param || SALES_DEFAULT.ref_param, utm: c.utm !== undefined ? !!c.utm : true, products };
}
// Nơi link của đại sứ dẫn tới: landing page do admin cấu hình + mã đại sứ (+ UTM);
// chưa có landing page thì về trang đăng ký tư vấn của AMS (khách để lại thông tin, gán cho đại sứ).
function salesTarget(agent, key) {
  const c = salesConfig(store.read('portal', {}).sales_links);
  const p = SALES_PRODUCTS.find((x) => x.key === key && c.products[x.key].visible !== false);
  if (!p) return null;
  const base = c.products[p.key].url;
  if (!base) return { product: p, landing: false, url: `/dang-ky-tu-van.html?ref=${encodeURIComponent(agent.code)}&p=${p.key}` };
  const u = new URL(base); u.searchParams.set(c.ref_param, agent.code);
  if (c.utm) { u.searchParams.set('utm_source', 'ams'); u.searchParams.set('utm_medium', 'ambassador'); u.searchParams.set('utm_campaign', p.key); }
  return { product: p, landing: true, url: u.toString() };
}
// Link của một đại sứ cho từng sản phẩm. Mọi link đi qua /r/<mã>?p=<sản phẩm> để đếm lượt bấm rồi chuyển tiếp.
function agentSalesLinks(agent, now = new Date()) {
  const c = salesConfig(store.read('portal', {}).sales_links);
  const since = new Date(now.getTime() - 30 * 864e5).toISOString(); const clicks = {};
  for (const k of store.read('link_clicks', [])) if (k.agent_id === agent.id && k.at >= since) clicks[k.product || ''] = (clicks[k.product || ''] || 0) + 1;
  return SALES_PRODUCTS.filter((p) => c.products[p.key].visible !== false).map((p) => {
    const u = new URL(agent.affiliate_link); u.searchParams.set('p', p.key);
    return { key: p.key, group: p.group, brand: p.brand, name: p.name, url: u.toString(), landing: !!c.products[p.key].url, clicks_30d: clicks[p.key] || 0 };
  });
}
// Ghi một lượt bấm link (giữ tối đa 50.000 dòng gần nhất)
function logClick(agent, product, meta = {}) {
  const list = store.read('link_clicks', []);
  list.push({ id: store.uid('ck'), agent_id: agent.id, product: product || null, at: new Date().toISOString(), ...meta });
  store.write('link_clicks', list.length > 50000 ? list.slice(-50000) : list);
}
function portalConfig() {
  const s = store.read('portal', {});
  return {
    school_summit: { ...PORTAL_DEFAULT.school_summit, ...(s.school_summit || {}) },
    elite: { ...PORTAL_DEFAULT.elite, ...(s.elite || {}) },
    ican_learning: { ...PORTAL_DEFAULT.ican_learning, ...(s.ican_learning || {}), product_links: { ...PORTAL_DEFAULT.ican_learning.product_links, ...((s.ican_learning || {}).product_links || {}) } },
    terms: termsConfig(s.terms),
    sales_links: salesConfig(s.sales_links),
  };
}
const isUrl = (u) => !u || /^https?:\/\/[^\s]+$/i.test(u);
function savePortal(input) {
  const cur = portalConfig(); const b = input || {};
  const next = { school_summit: { ...cur.school_summit }, elite: { ...cur.elite }, ican_learning: { ...cur.ican_learning, product_links: { ...cur.ican_learning.product_links } }, terms: { ...cur.terms }, sales_links: JSON.parse(JSON.stringify(cur.sales_links)) };
  if (b.terms) {
    const t = b.terms; const content = t.content !== undefined ? String(t.content).replace(/\r\n/g, '\n').trim().slice(0, 60000) : cur.terms.content;
    const title = t.title !== undefined ? str(t.title, 160) : cur.terms.title;
    if (!content) throw err(400, 'Nội dung điều khoản không được để trống');
    if (content !== cur.terms.content || title !== cur.terms.title) next.terms = { title: title || DEFAULT_TERMS.title, content, version: termsVersion(content), updated_at: new Date().toISOString(), is_default: false };
  }
  if (b.school_summit) {
    const s = b.school_summit;
    if (s.url !== undefined) { if (!isUrl(str(s.url, 500))) throw err(400, 'Link School Summit phải bắt đầu bằng http:// hoặc https://'); next.school_summit.url = str(s.url, 500); }
    for (const k of ['title', 'description']) if (s[k] !== undefined) next.school_summit[k] = str(s[k], 400);
    if (s.visible !== undefined) next.school_summit.visible = !!s.visible;
  }
  if (b.elite) {
    for (const k of ['title', 'description']) if (b.elite[k] !== undefined) next.elite[k] = str(b.elite[k], 400);
    if (b.elite.visible !== undefined) next.elite.visible = !!b.elite.visible;
  }
  if (b.ican_learning) {
    if (b.ican_learning.visible !== undefined) next.ican_learning.visible = !!b.ican_learning.visible;
    for (const [k] of ICAN_PRODUCTS) {
      const v = (b.ican_learning.product_links || {})[k];
      if (v === undefined) continue;
      if (!isUrl(str(v, 500))) throw err(400, 'Link sản phẩm phải bắt đầu bằng http:// hoặc https://');
      next.ican_learning.product_links[k] = str(v, 500);
    }
  }
  if (b.sales_links) {
    const sl = b.sales_links;
    if (sl.ref_param !== undefined) { const r = str(sl.ref_param, 40); if (!/^[A-Za-z0-9_-]+$/.test(r)) throw err(400, 'Tên tham số mã đại sứ chỉ gồm chữ, số, gạch dưới hoặc gạch ngang'); next.sales_links.ref_param = r; }
    if (sl.utm !== undefined) next.sales_links.utm = !!sl.utm;
    for (const p of SALES_PRODUCTS) {
      const v = (sl.products || {})[p.key]; if (!v) continue;
      if (v.url !== undefined) { const u = str(v.url, 500); if (!isUrl(u)) throw err(400, `Link ${p.name} phải bắt đầu bằng http:// hoặc https://`); next.sales_links.products[p.key].url = u; }
      if (v.visible !== undefined) next.sales_links.products[p.key].visible = !!v.visible;
    }
  }
  store.write('portal', { ...next, terms: next.terms.is_default ? undefined : next.terms });
  return next;
}

/* ---------- Galaxy Elite Awards: chương trình thi đua thưởng Quý, thưởng Kỳ ---------- */
const AWARD_TYPES = { quarter: 'Thưởng Quý', period: 'Thưởng Kỳ' };
function awardInput(b, base = {}) {
  const type = b.type !== undefined ? b.type : base.type || 'quarter';
  if (!AWARD_TYPES[type]) throw err(400, 'Loại chương trình không hợp lệ');
  const title = b.title !== undefined ? str(b.title, 160) : base.title;
  if (!title) throw err(400, 'Vui lòng nhập tên chương trình');
  const date = (v, label) => { const s = str(v, 10); if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err(400, label + ' không hợp lệ'); return s; };
  return {
    ...base, type, title,
    period_label: b.period_label !== undefined ? str(b.period_label, 80) : base.period_label || '',
    description: b.description !== undefined ? str(b.description, 2000) : base.description || '',
    rewards: b.rewards !== undefined ? str(b.rewards, 2000) : base.rewards || '',
    conditions: b.conditions !== undefined ? str(b.conditions, 2000) : base.conditions || '',
    date_start: b.date_start !== undefined ? date(b.date_start, 'Ngày bắt đầu') : base.date_start || '',
    date_end: b.date_end !== undefined ? date(b.date_end, 'Ngày kết thúc') : base.date_end || '',
    visible: b.visible !== undefined ? !!b.visible : base.visible !== false,
  };
}
const awards = () => store.read('elite_awards', []);
function createAward(b) { const list = awards(); const a = { id: store.uid('aw'), created_at: new Date().toISOString(), ...awardInput(b || {}) }; list.push(a); store.write('elite_awards', list); return a; }
function updateAward(id, b) { const list = awards(); const i = list.findIndex((x) => x.id === id); if (i < 0) throw err(404, 'Không tìm thấy chương trình'); list[i] = awardInput(b || {}, list[i]); store.write('elite_awards', list); return list[i]; }
function deleteAward(id) { const list = awards(); const i = list.findIndex((x) => x.id === id); if (i < 0) throw err(404, 'Không tìm thấy chương trình'); list.splice(i, 1); store.write('elite_awards', list); return { ok: true }; }

/* ---------- Chiến dịch theo thương hiệu ---------- */
const BRAND_RE = [[/hocmai/i, 'hocmai'], [/funix/i, 'funix'], [/ican/i, 'icanconnect']];
const brandOfText = (s) => { for (const [re, b] of BRAND_RE) if (re.test(s || '')) return b; return null; };
function campaignBrand(c) {
  if (c.brand && GROUPS[c.brand]) return c.brand;
  const tag = (String(c.name || '').match(/^\s*\[([^\]]+)\]/) || [])[1];
  return brandOfText(tag) || brandOfText(c.id) || null;
}
const LIVE = ['active', 'upcoming'];
function campaignView(c) {
  const g = campaignBrand(c);
  return {
    id: c.id, name: String(c.name || '').replace(/^\s*\[[^\]]+\]\s*/, ''), brand: g, brand_label: g ? GROUPS[g] : '', status: c.status || 'active',
    logo_badge: c.logo_badge || '', description: c.description || '',
    date_start: c.date_start || c.start_date || '', date_end: c.date_end || c.end_date || '',
    product_name: c.product_name || c.product || '', target_audience: c.target_audience || '', study_format: c.study_format || c.learning_format || '', region: c.region || '',
    commission_rate: c.commission_rate == null ? '' : c.commission_rate, commission_bonus: c.commission_bonus || '', rank_bonus: c.rank_bonus || '',
    gift_code: c.gift_code || '', partner_code: c.partner_code || '', link_template: c.link_template || '',
  };
}
function campaignsForAgent() {
  const items = store.read('campaigns', []).filter((c) => c.status !== 'draft' && c.visible !== false).map(campaignView);
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); // quá ngày kết thúc thì coi là đã kết thúc
  const live = items.filter((c) => LIVE.includes(c.status) && !(c.date_end && String(c.date_end).slice(0, 10) < today));
  const pc = portalConfig();
  const awardList = awards().filter((a) => a.visible !== false).sort((a, b) => (a.type === b.type ? String(b.date_start).localeCompare(String(a.date_start)) : a.type.localeCompare(b.type)))
    .map((a) => ({ ...a, type_label: AWARD_TYPES[a.type] }));
  return {
    brands: Object.entries(GROUPS).map(([group, label]) => ({ group, label, campaigns: live.filter((c) => c.brand === group) })),
    other: live.filter((c) => !c.brand),
    school_summit: pc.school_summit.visible ? { title: pc.school_summit.title, description: pc.school_summit.description, url: pc.school_summit.url } : null,
    elite: pc.elite.visible ? { title: pc.elite.title, description: pc.elite.description, awards: awardList } : null,
  };
}

/* ---------- Tài nguyên nội dung: mục Tuyển sinh (theo thương hiệu) và Tuyển dụng ---------- */
function contentsForAgent() {
  const camps = Object.fromEntries(store.read('campaigns', []).map((c) => [c.id, c]));
  const items = store.read('contents', []).filter((x) => x.visible !== false).map((x) => {
    const section = x.section === 'recruitment' ? 'recruitment' : 'admissions';
    const c = camps[x.campaign_id];
    const brand = section === 'recruitment' ? null : (x.brand && GROUPS[x.brand] ? x.brand : (c ? campaignBrand(c) : null) || brandOfText(String(x.title || '').match(/^\s*\[([^\]]+)\]/)?.[1]));
    return { id: x.id, section, brand, campaign_id: x.campaign_id || '', campaign_name: c ? campaignView(c).name : '', title: x.title, category: x.category, target: x.target, content_html: x.content_html, image_url: x.image_url, video_url: x.video_url, created_at: x.created_at };
  }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { items, brands: Object.entries(GROUPS).map(([group, label]) => ({ group, label })) };
}

/* ---------- Hồ sơ đại sứ ---------- */
const AV_DIR = path.join(store.DATA_DIR, 'avatars');
const safeId = (id) => String(id).replace(/[^\w-]/g, '');
const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const MAGIC = { jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, png: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, webp: (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' };
const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^84/, '0');
const avatarUrl = (a) => (a && a.avatar ? '/api/agent/avatar?v=' + a.avatar.v : null);

function updateProfile(agentId, b) {
  b = b || {};
  const agents = store.read('agents'); const a = agents.find((x) => x.id === agentId); if (!a) throw err(404, 'Không tìm thấy tài khoản');
  const email = b.email !== undefined ? str(b.email, 120).toLowerCase() : a.email;
  const phone = b.phone !== undefined ? normPhone(b.phone) : normPhone(a.phone);
  if (b.email !== undefined && email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw err(400, 'Email không hợp lệ');
  if (b.phone !== undefined && !/^0\d{8,10}$/.test(phone)) throw err(400, 'Số điện thoại không hợp lệ');
  const changed = (b.email !== undefined && email !== (a.email || '')) || (b.phone !== undefined && phone !== normPhone(a.phone));
  if (!changed) return { agent: a, changed: false };
  // Email và SĐT là thông tin đăng nhập: cần mật khẩu hiện tại để đổi.
  if (!a.password_hash || !verifyPassword(String(b.current_password || ''), a.password_hash)) throw err(400, 'Nhập đúng mật khẩu hiện tại để đổi email hoặc số điện thoại');
  for (const o of agents) {
    if (o.id === a.id) continue;
    if (email && o.email === email) throw err(409, 'Email này đã được dùng cho một tài khoản khác');
    if (b.phone !== undefined && normPhone(o.phone) === phone) throw err(409, 'Số điện thoại này đã được dùng cho một tài khoản khác');
  }
  a.profile_history = [...(a.profile_history || []), { at: new Date().toISOString(), email: [a.email || '', email], phone: [a.phone || '', phone] }];
  a.email = email; if (b.phone !== undefined) a.phone = phone;
  store.write('agents', agents);
  return { agent: a, changed: true };
}
function setAvatar(agentId, dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw err(400, 'Ảnh không hợp lệ, chọn tệp JPEG, PNG hoặc WebP');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 300 * 1024) throw err(400, 'Ảnh quá lớn, tối đa 300KB');
  if (!MAGIC[m[1]](buf)) throw err(400, 'Nội dung ảnh không hợp lệ');
  const agents = store.read('agents'); const a = agents.find((x) => x.id === agentId); if (!a) throw err(404, 'Không tìm thấy tài khoản');
  fs.mkdirSync(AV_DIR, { recursive: true });
  removeAvatarFiles(agentId);
  fs.writeFileSync(path.join(AV_DIR, safeId(agentId) + '.' + EXT[m[1]]), buf);
  a.avatar = { ext: EXT[m[1]], v: Date.now() }; store.write('agents', agents);
  return avatarUrl(a);
}
function removeAvatarFiles(agentId) { for (const e of Object.values(EXT)) { try { fs.unlinkSync(path.join(AV_DIR, safeId(agentId) + '.' + e)); } catch { /* none */ } } }
function clearAvatar(agentId) {
  const agents = store.read('agents'); const a = agents.find((x) => x.id === agentId); if (!a) throw err(404, 'Không tìm thấy tài khoản');
  removeAvatarFiles(agentId); delete a.avatar; store.write('agents', agents); return { ok: true };
}
function avatarFile(agent) {
  if (!agent || !agent.avatar) return null;
  const f = path.join(AV_DIR, safeId(agent.id) + '.' + agent.avatar.ext);
  return fs.existsSync(f) ? { file: f, mime: MIME[agent.avatar.ext] } : null;
}

/* ---------- ICAN Learning Platform ----------
   Chưa kết nối API thật của ICAN Learning: tài khoản được ghi nhận ở AMS (mô phỏng). Mật khẩu không được lưu;
   khi có API, adapter provision() sẽ chuyển mật khẩu trực tiếp sang ICAN Learning. */
const GENDERS = ['Nam', 'Nữ', 'Khác'];
const provision = () => ({ ok: true, mode: 'simulated' });
function createIcanAccount(agent, b) {
  b = b || {};
  const need = (k, label) => { if (!str(b[k])) throw err(400, `Vui lòng nhập ${label}`); return str(b[k], 200); };
  const first = need('first_name', 'Tên'), last = need('last_name', 'Họ'); const dob = need('dob', 'Ngày sinh');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob > new Date().toISOString().slice(0, 10) || dob < '1900-01-01') throw err(400, 'Ngày sinh không hợp lệ');
  const gender = need('gender', 'Giới tính'); if (!GENDERS.includes(gender)) throw err(400, 'Giới tính không hợp lệ');
  const email = need('email', 'Email').toLowerCase(); const re = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!re.test(email)) throw err(400, 'Email không hợp lệ');
  const phone = normPhone(need('phone', 'Số điện thoại')); if (!/^0\d{8,10}$/.test(phone)) throw err(400, 'Số điện thoại không hợp lệ');
  const pw = String(b.password || '');
  if (pw.length < 8) throw err(400, 'Mật khẩu tối thiểu 8 ký tự');
  if (pw !== String(b.password2 || '')) throw err(400, 'Xác nhận mật khẩu không khớp');
  const province = need('province', 'Tỉnh/Thành phố');
  const repName = need('rep_name', 'Tên người đại diện'); const repEmail = need('rep_email', 'Email người đại diện').toLowerCase();
  if (!re.test(repEmail)) throw err(400, 'Email người đại diện không hợp lệ');
  const repPhone = normPhone(need('rep_phone', 'Số điện thoại người đại diện')); if (!/^0\d{8,10}$/.test(repPhone)) throw err(400, 'Số điện thoại người đại diện không hợp lệ');
  const list = store.read('ican_learning', []);
  if (list.some((x) => x.username === email)) throw err(409, 'Email này đã có tài khoản ICAN Learning');
  provision();
  const acc = {
    id: store.uid('icl'), agent_id: agent.id, username: email, first_name: first, last_name: last, full_name: `${last} ${first}`, dob, gender, email,
    phone_code: str(b.phone_code, 6) || '+84', phone, province, address: str(b.address, 300), rep_name: repName, rep_email: repEmail, rep_phone_code: str(b.rep_phone_code, 6) || '+84', rep_phone: repPhone,
    status: 'created', mode: 'simulated', learning: null, created_at: new Date().toISOString(),
  };
  list.push(acc); store.write('ican_learning', list);
  return icanView(acc);
}
const icanView = ({ id, username, full_name, first_name, last_name, dob, gender, email, phone_code, phone, province, address, rep_name, rep_email, rep_phone, status, created_at, learning }) => ({ id, username, full_name, first_name, last_name, dob, gender, email, phone_code, phone, province, address, rep_name, rep_email, rep_phone, status, created_at, learning });
function icanAccounts(agentId, q = {}) {
  const t = str(q.q || '', 80).toLowerCase();
  const f = ['name', 'email', 'phone', 'username'].reduce((o, k) => ({ ...o, [k]: str(q[k] || '', 80).toLowerCase() }), {});
  let list = store.read('ican_learning', []).filter((x) => x.agent_id === agentId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (t) list = list.filter((x) => [x.full_name, x.email, x.phone, x.username].some((v) => String(v).toLowerCase().includes(t)));
  if (f.name) list = list.filter((x) => x.full_name.toLowerCase().includes(f.name));
  if (f.email) list = list.filter((x) => x.email.includes(f.email));
  if (f.phone) list = list.filter((x) => normPhone(x.phone).includes(normPhone(f.phone)));
  if (f.username) list = list.filter((x) => x.username.includes(f.username));
  const size = Math.min(50, Math.max(1, +q.size || 5)); const pages = Math.max(1, Math.ceil(list.length / size)); const page = Math.min(pages, Math.max(1, +q.page || 1));
  const pc = portalConfig().ican_learning;
  return { total: list.length, page, size, pages, items: list.slice((page - 1) * size, page * size).map(icanView), product_links: Object.fromEntries(ICAN_PRODUCTS.map(([k, label]) => [k, { label, url: pc.product_links[k] || '' }])) };
}
const icanStudy = (agentId) => ({ items: store.read('ican_learning', []).filter((x) => x.agent_id === agentId).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(icanView) });
const icanAll = () => { const ag = Object.fromEntries(store.read('agents').map((a) => [a.id, a])); return store.read('ican_learning', []).map((x) => ({ ...icanView(x), agent_code: (ag[x.agent_id] || {}).code, agent_name: (ag[x.agent_id] || {}).name })); };

/* ---------- Điều khoản và chính sách (admin chỉnh, đại sứ phải đọc hết mới đồng ý khi đăng ký) ----------
   Định dạng nội dung: dòng bắt đầu "## " là tiêu đề mục, dòng bắt đầu "- " là gạch đầu dòng, còn lại là đoạn văn. */
const DEFAULT_TERMS = {
  title: 'Điều khoản và chính sách',
  // Bản "ĐIỀU KHOẢN NGƯỜI DÙNG" của Galaxy Education, lấy từ trang điều khoản chính thức (ge-policies). Admin dán bản mới ở trang Cổng Đại sứ khi có thay đổi.
  get content() { try { return fs.readFileSync(path.join(__dirname, 'terms-default.html'), 'utf8').trim(); } catch { return '## Điều khoản và chính sách\nNội dung điều khoản chưa được cấu hình.'; } },
};
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 6);
const termsVersion = (content) => new Date().toISOString().slice(0, 10) + '-' + sha(content);

/* Làm sạch HTML điều khoản: chỉ giữ thẻ trình bày an toàn, bỏ mọi thuộc tính lạ, script, style, sự kiện. */
const TAGS = new Set(['h2', 'h3', 'h4', 'p', 'div', 'span', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a']);
const escText = (t) => t.replace(/&(?!(#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function safeAttrs(tag, raw) {
  const out = []; const re = /([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi; let m;
  while ((m = re.exec(raw))) {
    const k = m[1].toLowerCase(), v = (m[2] !== undefined ? m[2] : m[3]).trim();
    if (k === 'style' && /^(list-style-type:\s*(none|circle|disc|square|decimal)|text-align:\s*(center|left|right))\s*;?$/i.test(v)) out.push(`style="${escAttr(v)}"`);
    else if (k === 'start' && tag === 'ol' && /^\d{1,3}$/.test(v)) out.push(`start="${v}"`);
    else if (k === 'href' && tag === 'a' && /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(v)) out.push(`href="${escAttr(v)}" target="_blank" rel="noopener noreferrer"`);
    else if ((k === 'colspan' || k === 'rowspan') && /^\d{1,2}$/.test(v)) out.push(`${k}="${v}"`);
  }
  return out.length ? ' ' + out.join(' ') : '';
}
function sanitizeHtml(html) {
  const src = String(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, '');
  let out = '', last = 0, m; const re = /<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  while ((m = re.exec(src))) {
    out += escText(src.slice(last, m.index)); last = re.lastIndex;
    const tag = m[2].toLowerCase(); if (!TAGS.has(tag)) continue;
    if (tag === 'br') { out += '<br>'; continue; }
    out += m[1] ? `</${tag}>` : `<${tag}${safeAttrs(tag, m[3])}>`;
  }
  return out + escText(src.slice(last));
}
/* Nội dung dạng chữ thường: dòng "## " là tiêu đề mục, dòng "- " là gạch đầu dòng, còn lại là đoạn văn. */
function plainToHtml(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean); let out = '', open = false;
  const e = (t) => escText(t);
  for (const l of lines) {
    if (l.startsWith('- ')) { if (!open) { out += '<ul>'; open = true; } out += `<li>${e(l.slice(2))}</li>`; continue; }
    if (open) { out += '</ul>'; open = false; }
    out += l.startsWith('## ') ? `<h3>${e(l.slice(3))}</h3>` : `<p>${e(l)}</p>`;
  }
  return out + (open ? '</ul>' : '');
}
const looksHtml = (c) => /<\/?(h[1-6]|p|ul|ol|li|div|table|strong|br)\b/i.test(c);
function termsConfig(t) {
  if (t && t.content) return { title: t.title || DEFAULT_TERMS.title, content: t.content, version: t.version || termsVersion(t.content), updated_at: t.updated_at || null, is_default: false };
  const c = DEFAULT_TERMS.content;
  return { title: DEFAULT_TERMS.title, content: c, version: 'default-' + sha(c), updated_at: null, is_default: true };
}
function termsPublic() {
  const t = portalConfig().terms;
  return { title: t.title, version: t.version, updated_at: t.updated_at, html: looksHtml(t.content) ? sanitizeHtml(t.content) : plainToHtml(t.content) };
}

/* ---------- Đăng ký mã Đại sứ (form công khai) ---------- */
const PROVINCES = ['Hà Nội', 'TP. Hồ Chí Minh', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ', 'Huế', 'An Giang', 'Bắc Ninh', 'Cà Mau', 'Cao Bằng', 'Đắk Lắk', 'Điện Biên', 'Đồng Nai', 'Đồng Tháp', 'Gia Lai', 'Hà Tĩnh', 'Hưng Yên', 'Khánh Hòa', 'Lai Châu', 'Lạng Sơn', 'Lào Cai', 'Lâm Đồng', 'Nghệ An', 'Ninh Bình', 'Phú Thọ', 'Quảng Ngãi', 'Quảng Ninh', 'Quảng Trị', 'Sơn La', 'Tây Ninh', 'Thái Nguyên', 'Thanh Hóa', 'Tuyên Quang', 'Vĩnh Long'];
const JOBS = ['Giáo viên', 'Giảng viên', 'Sinh viên', 'Nhân viên văn phòng', 'Kinh doanh tự do', 'Phụ huynh', 'Marketing, truyền thông', 'Công nghệ thông tin', 'Khác'];
function registerMeta() { return { provinces: PROVINCES, jobs: JOBS, genders: GENDERS }; }

function registerPublic(b, ip) {
  b = b || {};
  const last = str(b.last_name, 60), first = str(b.first_name, 60);
  const name = (last || first) ? `${last} ${first}`.trim() : str(b.name, 120);
  if (!name) throw err(400, 'Vui lòng nhập họ và tên');
  if ((last || first) && (!last || !first)) throw err(400, 'Vui lòng nhập đủ Họ và Tên');
  const phone = normPhone(b.phone); const phone2 = b.phone2 ? normPhone(b.phone2) : '';
  const okPhone = (p) => /^0\d{9}$/.test(p);
  if (!okPhone(phone)) throw err(400, 'Số điện thoại 1 không hợp lệ (10 số, ví dụ 0912345678)');
  if (phone2 && !okPhone(phone2)) throw err(400, 'Số điện thoại 2 không hợp lệ');
  const full = (last || first); // form mới có đủ trường cá nhân, form cũ chỉ cần tên, SĐT, email
  const idn = str(b.id_number, 20).replace(/\s/g, '');
  let dob = str(b.dob, 10);
  if (full) {
    if (!GENDERS.includes(b.gender)) throw err(400, 'Vui lòng chọn giới tính');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || isNaN(Date.parse(dob))) throw err(400, 'Vui lòng nhập ngày sinh hợp lệ');
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    if (dob > today) throw err(400, 'Ngày sinh không được ở tương lai');
    if (dob < '1920-01-01') throw err(400, 'Ngày sinh không hợp lệ');
    if (!/^(\d{9}|\d{12})$/.test(idn)) throw err(400, 'Số CMT/CCCD gồm 9 hoặc 12 chữ số');
    if (!b.province) throw err(400, 'Vui lòng chọn Tỉnh/Thành phố');
  }
  if (b.accepted_terms !== true) throw err(400, 'Bạn cần đọc và đồng ý Điều khoản và chính sách để đăng ký');
  const t = portalConfig().terms;
  if (b.terms_version !== t.version) throw err(409, 'Điều khoản vừa được cập nhật, vui lòng đọc lại trước khi đồng ý');
  if (b.password != null && String(b.password) !== '' && b.password_confirm !== undefined && b.password !== b.password_confirm) throw err(400, 'Mật khẩu nhập lại không khớp');
  if (b.avatar) { // kiểm tra trước để không tạo tài khoản dở dang
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.avatar));
    if (!m) throw err(400, 'Ảnh không hợp lệ, chọn tệp JPEG, PNG hoặc WebP');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 300 * 1024) throw err(400, 'Ảnh quá lớn, tối đa 300KB');
    if (!MAGIC[m[1]](buf)) throw err(400, 'Nội dung ảnh không hợp lệ');
  }
  const agents = store.read('agents');
  if (idn && agents.some((a) => a.id_number === idn)) throw err(409, 'Số CMT/CCCD này đã được đăng ký mã Đại sứ');
  const referrer = str(b.referrer_code, 40);
  let upline = str(b.has_upline === 'no' ? '' : b.upline, 120);
  if (!upline && referrer && agents.some((a) => a.code.toLowerCase() === referrer.toLowerCase())) upline = referrer;
  const agent = require('./domain').registerAgent({ name, phone, email: b.email, province: b.province, upline, password: b.password, model: b.model });
  const all = store.read('agents'); const a = all.find((x) => x.id === agent.id);
  Object.assign(a, {
    last_name: last || undefined, first_name: first || undefined, gender: b.gender || undefined, dob: dob || undefined, id_number: idn || undefined,
    phone2: phone2 || undefined, job: str(b.job, 80) || undefined, referrer_code: referrer || undefined,
    terms_accepted: { version: t.version, at: new Date().toISOString(), ip: String(ip || '').slice(0, 60) },
  });
  store.write('agents', all);
  if (b.avatar) { try { setAvatar(a.id, b.avatar); } catch { /* đã kiểm tra trước, bỏ qua lỗi ghi tệp */ } }
  return a;
}

module.exports = { SALES_PRODUCTS, agentSalesLinks, salesTarget, logClick, termsPublic, registerMeta, registerPublic, DEFAULT_TERMS, portalConfig, savePortal, ICAN_PRODUCTS, AWARD_TYPES, awards, createAward, updateAward, deleteAward, campaignBrand, campaignsForAgent, contentsForAgent, updateProfile, setAvatar, clearAvatar, avatarFile, avatarUrl, createIcanAccount, icanAccounts, icanStudy, icanAll };
