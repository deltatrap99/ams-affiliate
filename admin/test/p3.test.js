const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p3-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');
const cs = require('../lib/catalog-seed');
let seq = 0;
const reg = (n, up) => d.registerAgent({ name: n, phone: '0906' + String(100000 + ++seq), email: 'p' + seq + '@x.vn', province: 'Hà Nội', upline: up });
const A = reg('Gốc'), B = reg('Con B', A.code), C = reg('Cháu C', B.code);

test('danh mục: mỗi dòng sản phẩm thuộc một sản phẩm của 3 thương hiệu, có Narra', () => {
  const cat = store.read('catalog');
  for (const l of cat.lines) assert.ok(cs.familyOf(l.id), 'thiếu sản phẩm cho ' + l.id);
  assert.ok(cat.lines.some((l) => l.id === 'icc-narra'));
  const all = cs.FAMILIES.flatMap(([, f]) => f);
  assert.deepEqual(all.sort(), ['Easy IELTS', 'Easy PASS', 'Easy SPEAK', 'FUNiX Mentor', 'FUNiX Vocational', 'Narra', 'SpeakWell', 'Test Prep', 'Tutoring'].sort());
});
test('đơn hàng trả về thương hiệu và sản phẩm, cả đơn cũ chưa lưu family', () => {
  const o = d.createOrder({ agent_id: A.id, line_id: 'hmo-testprep', amount: 3000000, customer: { name: 'K1', phone: '0912000001' }, type: 'full' });
  assert.equal(o.family, 'Test Prep');
  const orders = store.read('orders'); delete orders[0].family; store.write('orders', orders);
  const r = d.listOrders({}, A.id).items[0];
  assert.equal(r.brand, 'HOCMAI'); assert.equal(r.family, 'Test Prep');
});
test('khách hàng tiềm năng: L0 theo sản phẩm, L5 theo tháng, trùng không tính, đơn hàng đưa lên L6', () => {
  const p1 = d.createProspect({ name: 'KH 1', phone: '0933000001', family: 'Easy IELTS', agent_code: A.code, source: 'landing' });
  d.createProspect({ name: 'KH 2', phone: '0933000002', family: 'SpeakWell', agent_code: A.code, source: 'testsite' });
  const dup = d.createProspect({ name: 'KH 1 lại', phone: '0933000001', family: 'Easy IELTS', agent_code: A.code, source: 'landing' });
  assert.ok(dup.duplicate_of);
  d.createProspect({ name: 'KH Con', phone: '0933000003', family: 'Tutoring', agent_code: B.code, source: 'landing' });
  d.setProspectLevel(p1.id, 5, 'test');
  assert.throws(() => d.createProspect({ name: 'X', phone: '0933000009', family: 'Không có', agent_code: A.code }), /Sản phẩm/);
  assert.throws(() => d.setProspectLevel(p1.id, 7), /L0 đến L5/);
  const rp = d.agentReports(A.id);
  assert.equal(rp.prospects.me.l0, 2); assert.equal(rp.prospects.me.l5, 1); assert.equal(rp.prospects.me.cr, 50);
  assert.equal(rp.prospects.team.l0, 3, 'cả đội gồm cả khách của cấp dưới');
  assert.equal(rp.prospects.me.rows.find((r) => r.family === 'Easy IELTS').l0, 1);
  assert.equal(rp.prospects.me.rows.length, 9);
  d.createOrder({ agent_id: A.id, line_id: 'icc-easy-ielts', amount: 5000000, customer: { name: 'KH 1', phone: '0933000001' }, type: 'full' });
  assert.equal(store.read('prospects').find((p) => p.id === p1.id).level, 6);
});
test('báo cáo đội ngũ: toàn bộ cấp dưới, đại sứ mới, đang hoạt động, doanh số đội và cá nhân', () => {
  d.createOrder({ agent_id: C.id, line_id: 'icc-easy-pass', amount: 2000000, customer: { name: 'K', phone: '0912000009' }, type: 'full' });
  const rp = d.agentReports(A.id);
  assert.equal(rp.network.total, 2); assert.equal(rp.network.direct, 1); assert.equal(rp.network.new_this_month, 2);
  assert.equal(rp.network.active, 1); assert.equal(rp.network.active_rate, 50);
  assert.equal(rp.network.team_revenue, 2000000); assert.equal(rp.network.personal_revenue, 8000000);
  assert.equal(d.agentToday(A.id).reports.network.total, 2);
});
