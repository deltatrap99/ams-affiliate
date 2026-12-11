const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');

const reg = (o = {}) => d.registerAgent({ name: 'Nguyễn A', phone: '0900000001', email: 'a@x.vn', province: 'Hà Nội', ...o });
const cust = { name: 'KH', phone: '0911111111' };

test('đăng ký bắt buộc Tỉnh/Thành, link active ngay ở L4', () => {
  assert.throws(() => d.registerAgent({ name: 'B', phone: '1', email: 'b@x.vn' }), /Tỉnh\/Thành/);
  const a = reg();
  assert.equal(a.level, 4); assert.equal(a.link_active, true); assert.match(a.affiliate_link, /GE-/);
});
test('upline phải khớp đúng Họ-Tên hoặc mã; trùng email/SĐT bị chặn', () => {
  const up = store.read('agents')[0];
  const b = reg({ name: 'B', phone: '0900000002', email: 'b@x.vn', upline: up.name });
  assert.equal(b.upline_id, up.id);
  assert.throws(() => reg({ phone: '0900000003', email: 'c@x.vn', upline: 'Không có' }), /upline/i);
  assert.throws(() => reg({ phone: '0900000001', email: 'z@x.vn' }), /đã được đăng ký/);
});
test('đơn Cọc → Hoàn thiện cọc cùng flow; đơn đầu lên L7, upline lên L8', () => {
  const [up, b] = store.read('agents');
  const o = d.createOrder({ agent_id: b.id, product_id: 'gr-vn-1', customer: cust, type: 'deposit', deposit_amount: 300000 });
  assert.equal(o.status, 'deposited'); assert.equal(store.read('agents').find((a) => a.id === b.id).level, 4);
  assert.throws(() => d.completeDeposit(o.id, { amount: 1 }), /đủ/);
  const p = d.completeDeposit(o.id);
  assert.equal(p.status, 'paid');
  const agents = store.read('agents');
  assert.equal(agents.find((a) => a.id === b.id).level, 7);
  assert.equal(agents.find((a) => a.id === up.id).level, 8);
  assert.throws(() => d.completeDeposit(o.id), /Cọc/);
});
test('hoa hồng theo bảng hệ số sản phẩm T12/2026', () => {
  const at = '2026-12-15T00:00:00Z';
  assert.equal(d.commissionFor(10000000, 'icc-easy-ielts', at).amount, 2500000);   // 25%
  assert.equal(d.commissionFor(10000000, 'icc-sw-getready', at).rate, 20);          // 0,74
  assert.equal(d.commissionFor(10000000, 'icc-easy-pass', at).amount, 2700000);     // 27%
  assert.equal(d.commissionFor(10000000, 'hmo-tutor-culture', at).amount, 1600000); // 0,60 -> 16%
  assert.equal(d.commissionFor(10000000, 'fnx-lienket', at).amount, 0);             // n/a
  assert.equal(d.commissionFor(10000000, 'icc-easy-ielts', '2026-11-01T00:00:00Z').amount, 0, 'chưa có bảng trước T12');
});
test('đơn dòng chưa có giá niêm yết cần nhập giá; hoa hồng lưu snapshot', () => {
  const [, b] = store.read('agents');
  assert.throws(() => d.createOrder({ agent_id: b.id, line_id: 'icc-easy-pass', customer: cust }), /giá/);
  const o = d.createOrder({ agent_id: b.id, line_id: 'icc-easy-pass', amount: 5000000, customer: cust });
  assert.equal(o.commission_estimated, 1350000); assert.equal(o.commission_rate, 27);
});
test('Agent Status Layer', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const a = { level: 4, registered_at: '2026-11-20T00:00:00Z' };
  assert.equal(d.agentStatus(a, null, now), 'new');
  assert.equal(d.agentStatus(a, '2026-11-25T00:00:00Z', now), 'core');
  assert.equal(d.agentStatus(a, '2026-10-20T00:00:00Z', now), 'at_risk');
  assert.equal(d.agentStatus(a, '2026-09-20T00:00:00Z', now), 'inactive');
  assert.equal(d.agentStatus(a, '2026-03-01T00:00:00Z', now), 'churned');
  assert.equal(d.agentStatus({ level: 2 }, null, now), null);
});
test('bộ lọc đơn nâng cao + CSV', () => {
  const [, b] = store.read('agents');
  d.createOrder({ agent_id: b.id, product_id: 'gr-vn-1', customer: { name: 'Lê Văn Z', phone: '0922', email: 'z@k.vn' }, voucher: 'SALE10' });
  assert.equal(d.listOrders({ customer: 'lê văn' }).total, 1);
  assert.equal(d.listOrders({ voucher: 'sale' }).total, 1);
  assert.equal(d.listOrders({ status: 'deposited' }).total, 0);
  assert.equal(d.listOrders({ agent_code: b.code }).total, 3);
  const csv = d.toCSV(d.listOrders({}).items, [['id', 'Mã'], [(o) => o.customer.name, 'KH']]);
  assert.match(csv, /Lê Văn Z/);
});

test('Kho Contact: cảnh báo trùng, noti upline L0, liên kết khi đăng ký mã', () => {
  const up = store.read('agents')[0];
  const c1 = d.createContact({ name: 'Ứng viên A', phone: '+84 912 000 111', email: 'ua@x.vn', upline_code: up.code });
  assert.equal(c1.duplicate_of, null); assert.equal(c1.phone, '0912000111');
  assert.ok(store.read('notifications').some((n) => n.to === up.id && n.type === 'new_lead_l0'));
  const c2 = d.createContact({ name: 'A trùng', phone: '0912000111' });
  assert.equal(c2.duplicate_of.type, 'contact');
  const c3 = d.createContact({ name: 'Trùng đại sứ', phone: up.phone });
  assert.equal(c3.duplicate_of.type, 'agent');
  d.registerAgent({ name: 'Ứng viên A', phone: '0912000111', email: 'ua@x.vn', province: 'Huế' });
  const ct = store.read('contacts').find((x) => x.id === c1.id);
  assert.equal(ct.level, 4); assert.ok(ct.agent_id);
});
test('Job đơn đến hạn (6h) và contact quá hạn chạy một lần', () => {
  const [, b] = store.read('agents');
  const o = d.createOrder({ agent_id: b.id, product_id: 'gr-vn-1', customer: cust, type: 'deposit', deposit_amount: 100000 });
  const orders = store.read('orders'); orders.find((x) => x.id === o.id).due_at = new Date(Date.now() + 3600000).toISOString(); store.write('orders', orders);
  assert.equal(d.runJobs().dueSoon, 1); assert.equal(d.runJobs().dueSoon, 0);
  d.createContact({ name: 'Ứng viên B', phone: '0933999888', upline_code: store.read('agents')[0].code });
  const far = d.runJobs(new Date(Date.now() + 8 * 86400000));
  assert.ok(far.staleContacts >= 1);
});
test('Doanh thu theo nhóm SP, batch cấp bậc, Dashboard New Agent', () => {
  const r = d.revenueByGroup();
  assert.ok(r.rows.find((x) => x.group === 'icanconnect') && r.total.revenue > 0);
  const a = store.read('agents')[1];
  const res = d.batchLevel(`code,level\n${a.code},9\nXX-1,3\n${a.code},12`);
  assert.equal(res.updated, 1); assert.equal(res.errors.length, 2);
  const dash = d.newAgentDashboard();
  assert.ok(dash.kpi.new_agents_90d >= 1); assert.ok(dash.kpi.recruit_conversion_l0_l4 > 0);
});
