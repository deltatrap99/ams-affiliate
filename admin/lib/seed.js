// Idempotent bootstrap: products catalogue + migrate legacy affiliates.json into agents.json.
const store = require('./store');
function seed() {
  const cs = require('./catalog-seed');
  if (!store.read('catalog', null)) {
    store.write('catalog', { lines: cs.lineObjs(), variants: cs.VARIANTS });
    console.log('🌱 Seeded catalog (19 dòng sản phẩm, biến thể giá niêm yết ICC đã biết)');
  }
  // Di chuyển dữ liệu cũ: bổ sung dòng Narra nếu danh mục đã seed trước đó.
  const cat0 = store.read('catalog', null);
  if (cat0 && !cat0.lines.some((l) => l.id === 'icc-narra')) { cat0.lines.push(cs.lineObjs().find((l) => l.id === 'icc-narra')); store.write('catalog', cat0); }
  if (!store.read('commission_tables', null)) store.write('commission_tables', [cs.TABLE]);
  if (!store.read('agents', null)) {
    const aff = store.read('affiliates');
    const agents = aff.map((a, i) => ({
      id: 'ag-' + a.id.replace(/^aff-/, ''), code: 'GE-' + (a.partner_code || String(11000 + i)), legacy_code: a.code,
      name: a.name, email: (a.email || '').toLowerCase(), phone: String(a.phone || '').replace(/\s/g, ''), province: a.province || 'Chưa cập nhật',
      legacy: true, model: 'fullstack', upline_id: null, level: a.total_revenue > 0 ? 7 : 4, registered_at: new Date().toISOString(), joined_at: '2026-06-01T00:00:00Z',
      affiliate_link: `https://ams.galaxyedu.vn/r/GE-${a.partner_code || 11000 + i}`, link_active: a.status === 'active', support_id: null,
      level_history: [{ level: 4, at: new Date().toISOString(), reason: 'Migrate từ affiliates.json (chưa có lịch sử đơn)' }],
    }));
    store.write('agents', agents);
    console.log(`🌱 Migrated ${agents.length} affiliates → agents`);
  }
  if (!store.read('library', null)) store.write('library', {
    scripts: [
      { id: 'sc-1', stage: 'first_meeting', title: 'Gặp khách lần đầu', body: 'Chào anh/chị [Tên], em là [Đại sứ] từ Galaxy Education. Em xin 5 phút để hiểu mục tiêu học của [người học] và gợi ý lộ trình phù hợp, không áp lực mua ngay ạ.' },
      { id: 'sc-2', stage: 'objection', title: 'Xử lý từ chối "để suy nghĩ thêm"', body: 'Dạ em hiểu. Anh/chị còn băn khoăn điểm nào nhất: học phí, lộ trình hay thời gian học? Em gửi thêm thông tin đúng phần đó để mình dễ quyết định ạ.' },
      { id: 'sc-3', stage: 'closing', title: 'Chốt deal', body: 'Hiện chương trình ưu đãi còn đến [hạn]. Nếu mình giữ chỗ bằng khoản cọc nhỏ hôm nay, phần còn lại có thể hoàn thiện trước [ngày]. Em hỗ trợ tạo đơn ngay nhé?' },
      { id: 'sc-4', stage: 'follow_up', title: 'Follow-up sau tư vấn', body: 'Chào anh/chị [Tên], hôm qua mình có trao đổi về [sản phẩm]. Em gửi lại tóm tắt lộ trình và ưu đãi. Anh/chị cần em hỗ trợ thêm gì không ạ?' },
    ],
    slides: [],
  });
  for (const n of ['orders', 'notifications', 'contacts', 'prospects']) if (!store.read(n, null)) store.write(n, []);
}
module.exports = { seed };
