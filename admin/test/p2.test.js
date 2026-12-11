const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p2-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');
let seq = 0;
const reg = (n, up) => d.registerAgent({ name: n, phone: '0905' + String(100000 + ++seq), email: 'u' + seq + '@x.vn', province: 'Hà Nội', upline: up });
const sale = (a, phone, product = 'gr-vn-1') => d.createOrder({ agent_id: a.id, product_id: product, customer: { name: 'K' + phone, phone }, type: 'full' });
const DAY = 86400000;
const A = reg('Gốc A'), B = reg('Nhánh B', A.code), C = reg('Nhánh C', A.code), E = reg('Con E', B.code);

test('lead: cảnh báo trước 7 ngày và hết hạn sau 30 ngày; contact hết hạn không bị coi là trùng', () => {
  d.createContact({ name: 'Lead Cũ', phone: '0977000011', upline_code: A.code });
  d.createContact({ name: 'Lead Sắp', phone: '0977000012', upline_code: A.code });
  const cs = store.read('contacts');
  cs[0].created_at = new Date(Date.now() - 31 * DAY).toISOString(); cs[1].created_at = new Date(Date.now() - 25 * DAY).toISOString(); store.write('contacts', cs);
  const r = d.runJobs(); assert.equal(r.expiredContacts, 1); assert.equal(r.expiringContacts, 1);
  const after = store.read('contacts'); assert.equal(after[0].expired, true); assert.ok(!after[1].expired);
  assert.equal(d.runJobs().expiredContacts, 0, 'idempotent');
  const again = d.createContact({ name: 'Lead Cũ', phone: '0977000011', upline_code: A.code }); assert.equal(again.duplicate_of, null);
  assert.equal(d.agentToday(A.id).actions.leads_total, 2, 'contact hết hạn không còn trong việc cần làm');
});
test('org chart: doanh thu nhánh cộng dồn, cảnh báo khi một N-1 ≥ 50%', () => {
  sale(B, '0911000001'); sale(E, '0911000002'); sale(C, '0911000003');
  const t = d.orgTree();
  const a = t.roots.find((n) => n.id === A.id);
  assert.equal(a.size, 3); const b = a.children.find((n) => n.id === B.id);
  assert.equal(b.size, 1); assert.equal(b.team_revenue, b.own_revenue + b.children[0].own_revenue);
  // B nhánh = 2 đơn, C = 1 đơn: B chiếm 2/3 >= 50% -> cảnh báo ở A
  assert.equal(a.concentration.alert, true); assert.equal(a.concentration.top_id, B.id);
  assert.ok(t.alerts.some((x) => x.id === A.id));
  assert.equal(d.orgTree(B.id).roots[0].size, 1);
});
test('phễu: tính cumulative L0-L7, loại contact trùng và agent legacy', () => {
  d.createContact({ name: 'Chưa ĐK', phone: '0977000021' });
  const f = d.funnelReport();
  assert.equal(f.steps[0].reached, f.total); assert.ok(f.steps[4].reached >= 4); assert.ok(f.steps[7].reached >= 3);
  assert.ok(f.steps[1].reached <= f.steps[0].reached && f.steps[5].reached <= f.steps[4].reached);
  assert.ok(f.steps[4].cr_prev <= 100);
});
test('leader board: top 10, học viên distinct, top 3 theo nhóm, xếp hạng của mình', () => {
  sale(B, '0911000001', 'gr-vn-1'); // cùng học viên mua thêm: không tăng số học viên
  const l = d.leaderboard({}, new Date(), B.id);
  assert.equal(l.top_revenue[0].id, B.id); assert.equal(l.top_revenue[0].orders, 2); assert.equal(l.top_revenue[0].students, 1);
  assert.equal(l.me.revenue_rank, 1); assert.ok(l.by_group.icanconnect.length <= 3); assert.ok(l.top_revenue.length <= 10);
});
test('thông báo phân khúc: dry-run, lọc level/team, gửi 1 lần, validate', () => {
  assert.equal(d.broadcast({ dry_run: true, segment: { upline_code: A.code } }).count, 3);
  assert.equal(d.broadcast({ dry_run: true, segment: { status: ['churned'] } }).count, 0);
  assert.throws(() => d.broadcast({ title: 'x', body: '', segment: {} }), /nội dung/i);
  assert.throws(() => d.broadcast({ title: 'x', body: 'y', segment: { status: ['churned'] } }), /không có/i);
  const before = store.read('notifications').length;
  const r = d.broadcast({ title: 'Họp team', body: 'Thứ 6 này', segment: { upline_code: A.code }, email: true }, 'admin');
  assert.equal(r.count, 3); assert.equal(store.read('notifications').length, before + 3);
  assert.equal(store.read('broadcasts').length, 1);
});
