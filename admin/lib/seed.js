// Idempotent bootstrap: products catalogue + migrate legacy affiliates.json into agents.json.
const store = require('./store');
function seed() {
  const cs = require('./catalog-seed');
  if (!store.read('catalog', null)) {
    store.write('catalog', { lines: cs.lineObjs(), variants: cs.VARIANTS });
    console.log('🌱 Seeded catalog (19 dòng sản phẩm, biến thể giá niêm yết ICC đã biết)');
  }
  if (!store.read('commission_tables', null)) store.write('commission_tables', [cs.TABLE]);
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
