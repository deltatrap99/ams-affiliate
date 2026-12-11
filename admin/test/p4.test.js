const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p4-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');
const express = require('express');
const agentRouter = require('../routes/agent');

let server, base, cookie = '', me, other;
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc && sc.startsWith('ams_agent=')) cookie = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
};
test.before(async () => {
  const app = express(); app.use(express.json({ limit: '2mb' })); app.use('/api/agent', agentRouter);
  await new Promise((ok) => { server = app.listen(0, ok); }); base = 'http://127.0.0.1:' + server.address().port;
  me = d.registerAgent({ name: 'Đại Sứ Một', phone: '0911000001', email: 'one@x.vn', province: 'Hà Nội', password: 'matkhau123' });
  other = d.registerAgent({ name: 'Đại Sứ Hai', phone: '0911000002', email: 'two@x.vn', province: 'Huế', password: 'matkhau123' });
  d.registerAgent({ name: 'Tuyển Một', phone: '0911000003', email: 't1@x.vn', province: 'Huế', upline: me.code });
  d.registerAgent({ name: 'Tuyển Hai', phone: '0911000004', email: 't2@x.vn', province: 'Huế', upline: me.code });
  d.registerAgent({ name: 'Tuyển Ba', phone: '0911000005', email: 't3@x.vn', province: 'Huế', upline: other.code });
  assert.equal((await call('POST', '/api/agent/auth/login', { login: me.code, password: 'matkhau123' })).status, 200);
});
test.after(() => server.close());

test('hồ sơ: đổi SĐT, email, ảnh đại diện; chặn trùng và dữ liệu sai', async () => {
  assert.equal((await call('PATCH', '/api/agent/me', { phone: '0911000002' })).status, 409);
  assert.equal((await call('PATCH', '/api/agent/me', { email: 'TWO@x.vn' })).status, 409);
  assert.equal((await call('PATCH', '/api/agent/me', { email: 'khong-hop-le' })).status, 400);
  assert.equal((await call('PATCH', '/api/agent/me', { avatar: 'javascript:alert(1)' })).status, 400);
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const r = await call('PATCH', '/api/agent/me', { phone: '+84 988 777 666', email: 'Moi@X.vn', avatar: png });
  assert.equal(r.status, 200); assert.equal(r.data.phone, '0988777666'); assert.equal(r.data.email, 'moi@x.vn');
  const t = (await call('GET', '/api/agent/today')).data.me;
  assert.equal(t.avatar, png); assert.equal(t.email, 'moi@x.vn');
  assert.equal((await call('POST', '/api/agent/auth/login', { login: 'moi@x.vn', password: 'matkhau123' })).status, 200);
  assert.equal((await call('PATCH', '/api/agent/me', { avatar: null })).data.avatar, null);
});

test('xếp hạng tuyển dụng theo số đại sứ mới mở mã trong tháng', async () => {
  const lb = (await call('GET', '/api/agent/leaderboard')).data;
  assert.equal(lb.top_recruit[0].id, me.id); assert.equal(lb.top_recruit[0].recruits, 2);
  assert.equal(lb.top_recruit[1].recruits, 1); assert.equal(lb.recruits_total, 3);
  assert.equal(lb.me.recruit_rank, 1); assert.equal(lb.me.recruits, 2); assert.equal(lb.me.team_size, 2);
});

test('bảng hoa hồng có %DSC cố định, hệ số tháng và %DSC tháng', async () => {
  const c = (await call('GET', '/api/agent/catalog')).data;
  assert.equal(c.base_rate, 27);
  const l = c.lines.find((x) => x.id === 'icc-sw-hero'); assert.equal(l.coef, 0.74); assert.equal(l.rate, 20);
  assert.equal(c.lines.find((x) => x.id === 'icc-narra').rate, null);
});

test('chiến dịch: ẩn khi visible=false, gắn thương hiệu; nội dung có mục tuyển sinh hoặc tuyển dụng', async () => {
  store.write('campaigns', [{ id: 'a', name: '[HOCMAI] A', status: 'active' }, { id: 'b', name: 'B', brand: 'funix', status: 'active', visible: false }, { id: 'c', name: 'School Summit', brand: 'program', status: 'active', external_url: 'https://ams.hocmai.com/schoolsummit' }]);
  store.write('contents', [{ id: 'x', campaign_id: 'a', title: 'X' }, { id: 'y', campaign_id: '', section: 'recruit', title: 'Y' }]);
  const cs = (await call('GET', '/api/agent/campaigns')).data;
  assert.deepEqual(cs.map((x) => [x.id, x.brand]), [['a', 'hocmai'], ['c', 'program']]);
  const ct = (await call('GET', '/api/agent/contents')).data;
  assert.deepEqual(ct.map((x) => [x.id, x.section, x.brand]).sort(), [['x', 'admission', 'hocmai'], ['y', 'recruit', null]]);
});

test('thông báo: đánh dấu đã đọc tất cả rồi đánh dấu chưa đọc từng cái', async () => {
  const list = (await call('GET', '/api/agent/notifications')).data; assert.ok(list.length >= 1);
  await call('POST', '/api/agent/notifications/read', {});
  assert.equal((await call('GET', '/api/agent/today')).data.notifications.unread, 0);
  assert.equal((await call('POST', '/api/agent/notifications/unread', { ids: [list[0].id] })).data.marked, 1);
  assert.equal((await call('GET', '/api/agent/today')).data.notifications.unread, 1);
});

test('ICAN Learning: tạo tài khoản, kiểm tra dữ liệu, không lộ mật khẩu, chỉ thấy tài khoản của mình', async () => {
  const body = { first_name: 'Khang', last_name: 'Nguyễn', dob: '2015-04-12', gender: 'male', email: 'k@x.vn', phone: '0955000001', password: 'matkhau123', password_confirm: 'matkhau123', province: 'Hà Nội', rep_name: 'PH', rep_email: 'ph@x.vn', rep_phone: '0955100001' };
  assert.equal((await call('POST', '/api/agent/ican/accounts', { ...body, password_confirm: 'khac' })).status, 400);
  assert.equal((await call('POST', '/api/agent/ican/accounts', { ...body, rep_name: '' })).status, 400);
  const r = await call('POST', '/api/agent/ican/accounts', body);
  assert.equal(r.status, 201); assert.match(r.data.username, /^icl\d{6}$/); assert.equal(r.data.status, 'pending_sync');
  assert.ok(!JSON.stringify(r.data).includes('password'));
  assert.equal((await call('POST', '/api/agent/ican/accounts', body)).status, 409);
  const l = (await call('GET', '/api/agent/ican/accounts')).data; assert.equal(l.items.length, 1); assert.ok(l.links.length >= 4);
  const acc = store.read('ican_accounts'); acc.push({ ...acc[0], id: 'khac', agent_id: other.id, email: 'z@x.vn', phone: '0955999999' }); store.write('ican_accounts', acc);
  assert.equal((await call('GET', '/api/agent/ican/accounts')).data.items.length, 1);
});

test('public registration: old-form fields and terms acceptance', async () => {
  const d = require('../lib/domain');
  const base = { last_name: 'Trần', first_name: 'Thu Hà', gender: 'female', dob: '1995-04-02', email: 'thuha.reg@demo.vn', id_number: '001195000123', phone: '912 345 677', province: 'Hà Nội', password: 'matkhau123', password_confirm: 'matkhau123', has_upline: 'no', terms_accepted: true };
  assert.throws(() => d.normalizeRegistration({ ...base, terms_accepted: false }), /Điều khoản/);
  assert.throws(() => d.normalizeRegistration({ ...base, id_number: '123' }), /CCCD/);
  assert.throws(() => d.normalizeRegistration({ ...base, has_upline: 'yes', upline: '' }), /đại sứ giới thiệu/);
  assert.throws(() => d.normalizeRegistration({ ...base, password_confirm: 'khac12345' }), /không khớp/);
  const a = d.registerAgent(d.normalizeRegistration(base));
  assert.equal(a.name, 'Trần Thu Hà'); assert.equal(a.phone, '0912345677'); assert.equal(a.id_number, '001195000123');
  assert.ok(a.terms_accepted_at); assert.equal(a.terms_version, d.TERMS_VERSION);
  assert.throws(() => d.normalizeRegistration({ ...base, email: 'x2@demo.vn', phone: '0912000111' }), /CCCD đã được đăng ký/);
});
