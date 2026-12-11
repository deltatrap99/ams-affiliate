// Idempotent bootstrap: products catalogue + migrate legacy affiliates.json into agents.json.
const store = require('./store');
function seed() {
  if (!store.read('products', null)) {
    const P = (id, group, name, kind, months, price) => ({ id, group, name, kind, months, price, active: true });
    store.write('products', [
      P('fx-ai-6', 'funix', 'FUNiX Workshop Ứng dụng AI (6 tháng)', 'live', 6, 3000000),
      P('fx-ai-12', 'funix', 'FUNiX Workshop Ứng dụng AI (12 tháng)', 'live', 12, 5400000),
      P('hm-svact-3', 'hocmai', 'HOCMAI TopUni S-VACT (3 tháng)', 'self_learn', 3, 1200000),
      P('hm-svact-6', 'hocmai', 'HOCMAI TopUni S-VACT (6 tháng)', 'self_learn', 6, 2100000),
      P('ic-speak-3', 'icanconnect', 'Easy SPEAK for Adults (3 tháng)', 'live', 3, 4800000),
      P('ic-speak-12', 'icanconnect', 'Easy SPEAK for Adults (12 tháng)', 'live', 12, 12000000),
    ]);
    console.log('🌱 Seeded products (giá mẫu, cần thay bằng danh mục thật)');
  }
  if (!store.read('agents', null)) {
    const aff = store.read('affiliates');
    const agents = aff.map((a, i) => ({
      id: 'ag-' + a.id.replace(/^aff-/, ''), code: 'GE-' + (a.partner_code || String(11000 + i)), legacy_code: a.code,
      name: a.name, email: (a.email || '').toLowerCase(), phone: String(a.phone || '').replace(/\s/g, ''), province: a.province || 'Chưa cập nhật',
      model: 'fullstack', upline_id: null, level: a.total_revenue > 0 ? 7 : 4, registered_at: new Date().toISOString(), joined_at: '2026-06-01T00:00:00Z',
      affiliate_link: `https://ams.galaxyedu.vn/r/GE-${a.partner_code || 11000 + i}`, link_active: a.status === 'active', support_id: null,
      level_history: [{ level: 4, at: new Date().toISOString(), reason: 'Migrate từ affiliates.json (chưa có lịch sử đơn)' }],
    }));
    store.write('agents', agents);
    console.log(`🌱 Migrated ${agents.length} affiliates → agents`);
  }
  for (const n of ['orders', 'notifications']) if (!store.read(n, null)) store.write(n, []);
}
module.exports = { seed };
