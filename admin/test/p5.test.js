const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p5-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');
const portal = require('../lib/portal');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
let n = 0;
const form = (o = {}) => { n++; return { last_name: 'Nguyễn', first_name: 'An' + n, gender: 'Nữ', email: 'dk' + n + '@x.vn', dob: '1995-05-20', id_number: '0790950' + String(10000 + n).slice(-5), phone: '+84 90' + String(7000000 + n * 7), job: 'Giáo viên', province: 'Hà Nội', password: 'matkhau123', password_confirm: 'matkhau123', has_upline: 'no', ...o }; };
const accept = (o = {}) => ({ accepted_terms: true, terms_version: portal.termsPublic().version, ...o });

test('điều khoản: mặc định có nội dung, admin sửa thì đổi phiên bản', () => {
  const t = portal.termsPublic();
  assert.match(t.html, /ĐIỀU KHOẢN NGƯỜI DÙNG/); assert.match(t.html, /<table>/); assert.match(t.html, /<li>/); assert.doesNotMatch(t.html, /ng-bind|sd-model|<script/i);
  assert.equal(portal.portalConfig().terms.is_default, true);
  portal.savePortal({ terms: { title: 'Điều khoản AMS', content: '## I. Mở đầu\nNội dung chính thức.\n- Điều 1' } });
  const t2 = portal.termsPublic();
  assert.notEqual(t2.version, t.version); assert.equal(t2.title, 'Điều khoản AMS'); assert.match(t2.html, /^<h3>I\. Mở đầu<\/h3><p>Nội dung chính thức\.<\/p><ul><li>Điều 1<\/li><\/ul>$/);
  assert.throws(() => portal.savePortal({ terms: { content: '   ' } }), /trống/);
});
test('điều khoản HTML do admin dán được làm sạch (chống XSS)', () => {
  portal.savePortal({ terms: { content: '<h2 onclick="x()" style="text-align:center">Tiêu đề</h2><script>alert(1)</script><p style="background:url(javascript:x)">Đoạn <a href="javascript:alert(1)">xấu</a> <a href="https://galaxyedu.vn/t" onmouseover="y()">tốt</a> <img src=x onerror=alert(2)> &amp; 1 < 2</p><ol style="list-style-type: none" start="2"><li>Mục</li></ol>' } });
  const h = portal.termsPublic().html;
  assert.doesNotMatch(h, /script|onclick|onmouseover|onerror|javascript:|<img|url\(/i);
  assert.match(h, /<h2 style="text-align:center">Tiêu đề<\/h2>/); assert.match(h, /<a href="https:\/\/galaxyedu\.vn\/t" target="_blank" rel="noopener noreferrer">tốt<\/a>/);
  assert.match(h, /&amp; 1 &lt; 2/); assert.match(h, /<ol style="list-style-type: none" start="2">/);
  portal.savePortal({ terms: { content: '## I. Mở đầu\nNội dung chính thức.\n- Điều 1' } });
});
test('đăng ký: bắt buộc đồng ý điều khoản đúng phiên bản', () => {
  assert.throws(() => portal.registerPublic(form(), '1.1.1.1'), /đồng ý/);
  assert.throws(() => portal.registerPublic(form(accept({ terms_version: 'cu' })), '1.1.1.1'), /cập nhật/);
});
test('đăng ký đầy đủ form cũ: lưu hồ sơ, chuẩn hóa SĐT, ghi nhận đồng ý, có ảnh đại diện', () => {
  const a = portal.registerPublic(form(accept({ phone2: '0911222333', referrer_code: '', avatar: PNG })), '9.9.9.9');
  assert.match(a.code, /^GE-/); assert.match(a.name, /^Nguyễn An/);
  const s = store.read('agents').find((x) => x.id === a.id);
  assert.match(s.phone, /^0\d{9}$/); assert.equal(s.phone2, '0911222333'); assert.equal(s.gender, 'Nữ'); assert.equal(s.job, 'Giáo viên');
  assert.equal(s.terms_accepted.version, portal.termsPublic().version); assert.equal(s.terms_accepted.ip, '9.9.9.9');
  assert.ok(s.avatar && fs.existsSync(path.join(process.env.AMS_DATA_DIR, 'avatars', a.id + '.png')));
  assert.ok(s.password_hash);
});
test('đăng ký: kiểm tra dữ liệu, trùng CMT/CCCD, upline, và không tạo tài khoản dở dang khi ảnh lỗi', () => {
  const bad = (o, re) => assert.throws(() => portal.registerPublic(form(accept(o)), 'x'), re);
  bad({ phone: '123' }, /Số điện thoại 1/); bad({ phone2: '12' }, /Số điện thoại 2/); bad({ gender: '' }, /giới tính/); bad({ dob: '2999-01-01' }, /tương lai/);
  bad({ id_number: '12345' }, /CMT\/CCCD/); bad({ password_confirm: 'khac' }, /không khớp/); bad({ last_name: '' }, /Họ và Tên/);
  bad({ has_upline: 'yes', upline: 'Không có ai' }, /upline/);
  const before = store.read('agents').length;
  bad({ avatar: 'data:image/png;base64,AAAA' }, /Nội dung ảnh/);
  assert.equal(store.read('agents').length, before);
  const f = form(accept()); portal.registerPublic(f, 'x');
  bad({ id_number: f.id_number }, /CMT\/CCCD này đã/);
  assert.throws(() => portal.registerPublic({ ...form(accept()), email: f.email }, 'x'), /đã được đăng ký/);
});
test('đăng ký qua mã giới thiệu hoặc upline gắn đúng cấp trên', () => {
  const root = portal.registerPublic(form(accept()), 'x');
  const viaUpline = portal.registerPublic(form(accept({ has_upline: 'yes', upline: root.code })), 'x');
  assert.equal(viaUpline.upline_id, root.id);
  const viaRef = portal.registerPublic(form(accept({ referrer_code: root.code })), 'x');
  assert.equal(viaRef.upline_id, root.id);
  const meta = portal.registerMeta(); assert.equal(meta.provinces.length, 34); assert.ok(meta.jobs.includes('Giáo viên'));
});
