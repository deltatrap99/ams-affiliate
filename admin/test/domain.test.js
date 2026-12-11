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
  const o = d.createOrder({ agent_id: b.id, product_id: 'hm-svact-3', customer: cust, type: 'deposit', deposit_amount: 300000 });
  assert.equal(o.status, 'deposited'); assert.equal(store.read('agents').find((a) => a.id === b.id).level, 4);
  assert.throws(() => d.completeDeposit(o.id, { amount: 1 }), /đủ/);
  const p = d.completeDeposit(o.id);
  assert.equal(p.status, 'paid');
  const agents = store.read('agents');
  assert.equal(agents.find((a) => a.id === b.id).level, 7);
  assert.equal(agents.find((a) => a.id === up.id).level, 8);
  assert.throws(() => d.completeDeposit(o.id), /Cọc/);
});
test('hoa hồng tạm tính theo hệ số tháng', () => {
  store.write('settings', { commission: { baseRate: 0.1, coefByMonths: { 6: 1.5 } } });
  assert.equal(d.commissionFor(1000000, 6), 150000);
  assert.equal(d.commissionFor(1000000, 3), 100000);
  store.write('settings', {});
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
  d.createOrder({ agent_id: b.id, product_id: 'fx-ai-6', customer: { name: 'Lê Văn Z', phone: '0922', email: 'z@k.vn' }, voucher: 'SALE10' });
  assert.equal(d.listOrders({ customer: 'lê văn' }).total, 1);
  assert.equal(d.listOrders({ voucher: 'sale' }).total, 1);
  assert.equal(d.listOrders({ status: 'deposited' }).total, 0);
  assert.equal(d.listOrders({ agent_code: b.code }).total, 2);
  const csv = d.toCSV(d.listOrders({}).items, [['id', 'Mã'], [(o) => o.customer.name, 'KH']]);
  assert.match(csv, /Lê Văn Z/);
});
