const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p4-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
store.write('campaigns', [
  { id: 'c1', name: '[ICANCONNECT] Thưởng SpeakWell', status: 'active' },
  { id: 'c2', name: '[HOCMAI] Cũ', status: 'ended' },
  { id: 'c3', name: '[FUNiX] Ẩn', status: 'active', visible: false },
  { id: 'c4', name: 'Không tag', status: 'active', brand: 'hocmai', start_date: '2026-12-01', product: 'SP' },
  { id: 'c5', name: '[FUNiX] Hết hạn', status: 'active', date_end: '2020-01-01' },
]);
store.write('contents', [
  { id: 'a', campaign_id: 'c1', title: 'Bài ICAN', category: 'article', created_at: '2026-12-01' },
  { id: 'b', campaign_id: '', section: 'recruitment', title: 'Tuyển', category: 'article', created_at: '2026-12-02' },
  { id: 'x', campaign_id: 'c4', title: 'Ẩn', category: 'article', visible: false, created_at: '2026-12-03' },
]);
require('../lib/seed').seed();
const d = require('../lib/domain');
const portal = require('../lib/portal');
const { hashPassword } = require('../lib/auth');
let seq = 0;
const reg = (n, up) => d.registerAgent({ name: n, phone: '0907' + String(100000 + ++seq), email: 'q' + seq + '@x.vn', province: 'Hà Nội', upline: up, password: 'matkhau123' });
const A = reg('Gốc'), B = reg('Con B', A.code), C = reg('Con C', A.code), D = reg('Cháu D', B.code);

test('chiến dịch theo thương hiệu: chỉ chiến dịch đang chạy và hiển thị, tự nhận thương hiệu theo tên', () => {
  const r = portal.campaignsForAgent(); const by = Object.fromEntries(r.brands.map((b) => [b.group, b.campaigns.map((c) => c.id)]));
  assert.deepEqual(by.icanconnect, ['c1']); assert.deepEqual(by.hocmai, ['c4']); assert.deepEqual(by.funix, []);
  assert.equal(r.brands.find((b) => b.group === 'hocmai').campaigns[0].date_start, '2026-12-01');
  assert.equal(r.brands[0].campaigns[0].name, 'Thưởng SpeakWell');
});
test('School Summit và Galaxy Elite Awards: admin bật tắt và chỉnh nội dung', () => {
  assert.equal(portal.campaignsForAgent().school_summit.url, 'https://ams.hocmai.com/schoolsummit');
  portal.savePortal({ school_summit: { visible: false }, elite: { title: 'Elite X' } });
  assert.equal(portal.campaignsForAgent().school_summit, null);
  assert.equal(portal.campaignsForAgent().elite.title, 'Elite X');
  assert.throws(() => portal.savePortal({ school_summit: { url: 'javascript:alert(1)' } }), /http/);
  const a = portal.createAward({ type: 'quarter', title: 'Quý 4', rewards: 'R' }); portal.createAward({ type: 'period', title: 'Kỳ 12', visible: false });
  assert.deepEqual(portal.campaignsForAgent().elite.awards.map((x) => x.title), ['Quý 4']);
  assert.equal(portal.updateAward(a.id, { title: 'Quý 4 mới' }).title, 'Quý 4 mới');
  assert.throws(() => portal.createAward({ type: 'x', title: 't' }), /Loại/);
  portal.savePortal({ elite: { visible: false } }); assert.equal(portal.campaignsForAgent().elite, null);
});
test('tài nguyên: mục Tuyển sinh theo thương hiệu, Tuyển dụng riêng, bài ẩn không hiện', () => {
  const r = portal.contentsForAgent(); const m = Object.fromEntries(r.items.map((x) => [x.id, x]));
  assert.equal(m.a.section, 'admissions'); assert.equal(m.a.brand, 'icanconnect'); assert.equal(m.b.section, 'recruitment'); assert.equal(m.b.brand, null); assert.ok(!m.x);
});
test('hồ sơ: đổi email và SĐT cần mật khẩu, trùng thì từ chối', () => {
  assert.throws(() => portal.updateProfile(B.id, { email: 'moi@x.vn' }), /mật khẩu/);
  assert.throws(() => portal.updateProfile(B.id, { email: 'moi@x.vn', current_password: 'sai' }), /mật khẩu/);
  assert.throws(() => portal.updateProfile(B.id, { email: C.email, current_password: 'matkhau123' }), /Email/);
  assert.throws(() => portal.updateProfile(B.id, { phone: C.phone, current_password: 'matkhau123' }), /Số điện thoại/);
  assert.throws(() => portal.updateProfile(B.id, { phone: '123', current_password: 'matkhau123' }), /không hợp lệ/);
  const r = portal.updateProfile(B.id, { email: 'MOI@x.vn', phone: '0988 777 666', current_password: 'matkhau123' });
  assert.equal(r.agent.email, 'moi@x.vn'); assert.equal(r.agent.phone, '0988777666');
  assert.equal(portal.updateProfile(B.id, { email: 'moi@x.vn' }).changed, false);
});
test('ảnh đại diện: chỉ nhận JPEG, PNG, WebP hợp lệ và đủ nhỏ', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100)]).toString('base64');
  assert.throws(() => portal.setAvatar(B.id, 'data:text/html;base64,PGI+'), /không hợp lệ/);
  assert.throws(() => portal.setAvatar(B.id, 'data:image/png;base64,' + Buffer.from('not an image').toString('base64')), /không hợp lệ/);
  const url = portal.setAvatar(B.id, 'data:image/png;base64,' + png); assert.match(url, /^\/api\/agent\/avatar\?v=\d+$/);
  assert.ok(portal.avatarFile(store.read('agents').find((a) => a.id === B.id)));
  assert.throws(() => portal.setAvatar(B.id, 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(400 * 1024)]).toString('base64')), /lớn/);
  portal.clearAvatar(B.id); assert.equal(portal.avatarFile(store.read('agents').find((a) => a.id === B.id)), null);
});
test('xếp hạng tuyển dụng: đếm đại sứ tuyển trực tiếp trong tháng, đồng hạng xét quy mô đội', () => {
  const r = d.leaderboard({}, new Date(), A.id);
  assert.equal(r.top_recruit[0].id, A.id); assert.equal(r.top_recruit[0].recruits, 2); assert.equal(r.top_recruit[1].id, B.id);
  assert.equal(r.me.recruit_rank, 1); assert.equal(r.me.recruits, 2); assert.equal(r.me.team_size, 3);
  assert.equal(r.top_team[0].id, A.id); assert.equal(r.top_team[0].team_size, 3);
  assert.equal(d.leaderboard({ month: '2020-01' }).top_recruit.length, 0);
});
test('ICAN Learning: tạo tài khoản, không trùng email, không lưu mật khẩu, mỗi đại sứ chỉ thấy của mình', () => {
  const ok = { first_name: 'An', last_name: 'Nguyễn', dob: '2012-05-20', gender: 'Nam', email: 'HS1@x.vn', phone: '0911222333', password: 'matkhau123', password2: 'matkhau123', province: 'Hà Nội', rep_name: 'Bố', rep_email: 'bo@x.vn', rep_phone: '0911222334' };
  const a = portal.createIcanAccount(B, ok); assert.equal(a.username, 'hs1@x.vn'); assert.equal(a.full_name, 'Nguyễn An');
  assert.ok(!JSON.stringify(store.read('ican_learning')).includes('matkhau123'));
  assert.throws(() => portal.createIcanAccount(C, ok), /đã có tài khoản/);
  assert.throws(() => portal.createIcanAccount(B, { ...ok, email: 'x2@x.vn', password2: 'khac' }), /không khớp/);
  assert.throws(() => portal.createIcanAccount(B, { ...ok, email: 'x3@x.vn', dob: '2999-01-01' }), /Ngày sinh/);
  assert.throws(() => portal.createIcanAccount(B, { ...ok, email: 'x4@x.vn', rep_name: '' }), /người đại diện/);
  assert.equal(portal.icanAccounts(B.id).total, 1); assert.equal(portal.icanAccounts(C.id).total, 0);
  assert.equal(portal.icanAccounts(B.id, { name: 'zzz' }).total, 0); assert.equal(portal.icanAccounts(B.id, { phone: '0911 222 333' }).total, 1);
  assert.equal(portal.icanStudy(B.id).items.length, 1);
});
