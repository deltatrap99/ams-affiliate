const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-agent-'));
const store = require('../lib/store');
store.write('admins', []); store.write('affiliates', []);
require('../lib/seed').seed();
const d = require('../lib/domain');
const express = require('express');
const agentRouter = require('../routes/agent');

let server, base, cookie = '';
const call = async (method, url, body, ck = cookie) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(ck ? { Cookie: ck } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, sc, data: ct.includes('json') ? await r.json() : await r.text() };
};
test.before(async () => {
  const app = express(); app.use(express.json()); app.use('/api/agent', agentRouter);
  await new Promise((ok) => { server = app.listen(0, ok); }); base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

const A = { name: 'Trần Đại Sứ', phone: '0901234567', email: 'ds@x.vn', province: 'Hà Nội', password: 'matkhau123' };

test('đăng ký có mật khẩu → đăng nhập bằng mã / email / SĐT; sai mật khẩu bị từ chối; API cần session', async () => {
  const a = d.registerAgent(A);
  assert.ok(a.password_hash); assert.ok(!JSON.stringify(d.publicAgent(a)).includes('password_hash'));
  assert.equal((await call('GET', '/api/agent/today')).status, 401);
  assert.equal((await call('POST', '/api/agent/auth/login', { login: a.code, password: 'sai' })).status, 401);
  for (const login of [a.code, A.email.toUpperCase(), '+84 901 234 567']) {
    const r = await call('POST', '/api/agent/auth/login', { login, password: A.password }); assert.equal(r.status, 200, login);
    assert.match(r.sc, /HttpOnly/); cookie = r.sc.split(';')[0];
  }
});
test('đại sứ chưa có mật khẩu (migrate) không đăng nhập được', async () => {
  const b = d.registerAgent({ ...A, name: 'B', phone: '0907777777', email: 'b@x.vn', password: undefined });
  assert.equal(b.password_hash, null);
  assert.equal((await call('POST', '/api/agent/auth/login', { login: b.code, password: '' })).status, 401);
});
test('tạo đơn nhanh: chỉ vào tài khoản của mình, idempotent theo client_ref, Today View cập nhật', async () => {
  const me = store.read('agents').find((x) => x.email === 'ds@x.vn');
  const other = d.registerAgent({ ...A, name: 'Khác', phone: '0908888888', email: 'o@x.vn' });
  const body = { client_ref: 'ref-1', agent_id: other.id, product_id: 'gr-vn-1', customer: { name: 'KH', phone: '0911111111' }, type: 'full' };
  const r1 = await call('POST', '/api/agent/orders', body); assert.equal(r1.status, 201);
  assert.equal(r1.data.agent_id, me.id, 'không được ghi đơn cho người khác');
  const r2 = await call('POST', '/api/agent/orders', body); assert.equal(r2.status, 200); assert.equal(r2.data.id, r1.data.id);
  assert.equal(store.read('orders').length, 1);
  const t = (await call('GET', '/api/agent/today')).data;
  assert.equal(t.month.orders, 1); assert.ok(t.month.commission > 0); assert.equal(t.me.level, 7); assert.ok(t.me.recruit_link.includes('upline='));
  assert.equal((await call('GET', '/api/agent/orders')).data.total, 1);
});
test('cọc: hoàn thiện cọc chỉ với đơn của mình; hết hạn nằm trong việc cần làm', async () => {
  const dep = await call('POST', '/api/agent/orders', { client_ref: 'ref-2', product_id: 'gr-vn-1', customer: { name: 'K2', phone: '0922222222' }, type: 'deposit', deposit_amount: 200000 });
  assert.equal(dep.data.status, 'deposited');
  const t = (await call('GET', '/api/agent/today')).data; assert.equal(t.actions.deposits_due.length, 1);
  const other = d.createOrder({ agent_code: store.read('agents').find((x) => x.email === 'o@x.vn').code, product_id: 'gr-vn-1', customer: { name: 'Z', phone: '0933333333' }, type: 'deposit', deposit_amount: 100000 });
  assert.equal((await call('POST', `/api/agent/orders/${other.id}/complete-deposit`, {})).status, 404);
  assert.equal((await call('POST', `/api/agent/orders/${dep.data.id}/complete-deposit`, {})).data.status, 'paid');
});
test('đội nhóm, contact, thông báo, mục tiêu, đổi mật khẩu, QR', async () => {
  const me = store.read('agents').find((x) => x.email === 'ds@x.vn');
  const down = d.registerAgent({ ...A, name: 'N1', phone: '0944444444', email: 'n1@x.vn', upline: me.code });
  d.createOrder({ agent_id: down.id, product_id: 'gr-vn-1', customer: { name: 'K', phone: '0955555555' }, type: 'full' });
  const team = (await call('GET', '/api/agent/team')).data; assert.equal(team.size, 1); assert.ok(team.month_revenue > 0);
  const c = await call('POST', '/api/agent/contacts', { name: 'Lead 1', phone: '0966666666' }); assert.equal(c.status, 201);
  assert.equal((await call('PATCH', `/api/agent/contacts/${c.data.id}`, { level: 2 })).status, 200);
  assert.equal((await call('GET', '/api/agent/contacts')).data.items[0].level, 2);
  const n = (await call('GET', '/api/agent/notifications')).data; assert.ok(n.length >= 2);
  assert.equal((await call('POST', '/api/agent/notifications/read', {})).data.marked, n.filter((x) => !x.read).length);
  assert.equal((await call('PUT', '/api/agent/goal', { target: 20 })).status, 400);
  assert.equal((await call('PUT', '/api/agent/goal', { target: 10000000 })).status, 200);
  assert.equal((await call('GET', '/api/agent/today')).data.goal.target, 10000000);
  assert.equal((await call('POST', '/api/agent/auth/change-password', { current: 'sai', next: 'matkhaumoi1' })).status, 400);
  assert.equal((await call('POST', '/api/agent/auth/change-password', { current: A.password, next: 'matkhaumoi1' })).status, 200);
  const qr = await call('GET', '/api/agent/qr.svg'); assert.equal(qr.status, 200); assert.match(qr.data, /<svg/);
  await call('POST', '/api/agent/auth/logout'); assert.equal((await call('GET', '/api/agent/today')).status, 401);
});
