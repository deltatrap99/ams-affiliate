// Dữ liệu demo để xem thử AMS 2.0 trên máy local: `cd admin && npm run demo`
// Chỉ chạy khi chưa có đơn hàng nào (không ghi đè dữ liệu thật). Thêm --force để bỏ qua kiểm tra.
const store = require('../lib/store');
require('../lib/seed').seed();
const d = require('../lib/domain');
// Galaxy Elite Awards và tài khoản ICAN Learning mẫu (dữ liệu demo), chạy cả khi đã có dữ liệu cũ
function extras(me) {
  const portal = require('../lib/portal');
  if (!portal.awards().length) {
    portal.createAward({ type: 'quarter', title: 'Thi đua doanh số Quý 4/2026', period_label: 'Quý 4/2026', description: 'Chương trình mẫu để xem giao diện. Admin chỉnh nội dung thật trong trang Cổng Đại sứ.', rewards: 'Top 1: 10.000.000đ. Top 2: 5.000.000đ. Top 3: 3.000.000đ', conditions: 'Tính theo doanh số đã thanh toán trong quý', date_start: '2026-10-01', date_end: '2026-12-31' });
    portal.createAward({ type: 'period', title: 'Thi đua tuyển dụng tháng 12/2026', period_label: 'Kỳ 12/2026', description: 'Chương trình mẫu để xem giao diện.', rewards: 'Top 3 tuyển dụng nhiều đại sứ mới nhất nhận thưởng nóng', conditions: 'Đại sứ mới phải có mã đã kích hoạt trong kỳ', date_start: '2026-12-01', date_end: '2026-12-31' });
  }
  if (me && !store.read('ican_learning', []).length) portal.createIcanAccount(me, { first_name: 'An', last_name: 'Nguyễn Minh', dob: '2012-05-20', gender: 'Nam', email: 'an.nguyen.demo@example.com', phone: '0911000001', password: 'demo12345', password2: 'demo12345', province: 'Hà Nội', address: '12 Phố Demo', rep_name: 'Nguyễn Văn Bố', rep_email: 'bo.nguyen.demo@example.com', rep_phone: '0911000002' });
}
if (store.read('orders').length && !process.argv.includes('--force')) { extras(store.read('agents').find((a) => a.code === 'GE-10021')); console.log('Đã có dữ liệu đơn hàng, bỏ qua seed demo (dùng --force để ép).'); process.exit(0); }
const PW = 'demo12345';
const reg = (name, phone, email, province, upline) => d.registerAgent({ name, phone, email, province, upline, password: PW });
const me = reg('Nguyễn Thị Minh Anh', '0901000001', 'minhanh@demo.vn', 'Hà Nội');
const n1 = reg('Lê Văn Bình', '0901000002', 'binh@demo.vn', 'Đà Nẵng', me.code);
const n2 = reg('Phạm Thu Hà', '0901000003', 'ha@demo.vn', 'TP. Hồ Chí Minh', me.code);
const e1 = reg('Đỗ Quang Huy', '0901000010', 'huy@demo.vn', 'Hà Nội', n1.code);
const sale = (a, name, phone, o = {}) => d.createOrder({ agent_id: a.id, customer: { name, phone }, type: 'full', ...o });
sale(me, 'Khách A', '0988000001', { product_id: 'gr-vn-1' });
sale(me, 'Khách B', '0988000002', { line_id: 'icc-easy-pass', amount: 2400000, type: 'deposit', deposit_amount: 500000 });
sale(me, 'Khách G', '0988000007', { line_id: 'hmo-testprep', amount: 3000000 });
sale(me, 'Khách H', '0988000008', { line_id: 'fnx-mentor', amount: 6500000 });
sale(n2, 'Khách I', '0988000009', { line_id: 'hmo-tutor-language', amount: 4200000 });
sale(n1, 'Khách C', '0988000003', { product_id: 'gr-vn-1' }); sale(n1, 'Khách D', '0988000004', { product_id: 'gr-vn-1' });
sale(n2, 'Khách E', '0988000005', { product_id: 'gr-vn-1' }); sale(e1, 'Khách F', '0988000006', { product_id: 'gr-vn-1' });
d.createContact({ name: 'Trần Hoàng Nam', phone: '0977000001', upline_code: me.code });
d.createContact({ name: 'Vũ Mai Lan', phone: '0977000002', upline_code: me.code });
const cs = store.read('contacts'); cs[0].created_at = new Date(Date.now() - 24 * 86400000).toISOString(); store.write('contacts', cs);
const pro = (agent, name, phone, family, source, lvl) => { const p = d.createProspect({ name, phone, family, agent_code: agent.code, source }); if (lvl) d.setProspectLevel(p.id, lvl, 'demo'); };
pro(me, 'Nguyễn Hải Yến', '0966000001', 'Easy IELTS', 'landing', 5); pro(me, 'Trần Quốc Việt', '0966000002', 'SpeakWell', 'testsite', 2);
pro(me, 'Lê Thu Trang', '0966000003', 'SpeakWell', 'landing', 5); pro(me, 'Phan Minh Khôi', '0966000004', 'Easy PASS', 'landing', 0);
pro(me, 'Đặng Bảo Ngọc', '0966000005', 'Tutoring', 'testsite', 3); pro(me, 'Hoàng Gia Hân', '0966000006', 'Narra', 'landing', 0);
pro(me, 'Vũ Đức Anh', '0966000007', 'Test Prep', 'testsite', 5); pro(me, 'Bùi Thanh Tâm', '0966000008', 'FUNiX Mentor', 'landing', 1);
pro(n1, 'Ngô Phương Linh', '0966000011', 'Easy SPEAK', 'landing', 5); pro(n1, 'Đinh Công Minh', '0966000012', 'Tutoring', 'landing', 0);
pro(n2, 'Lý Kim Chi', '0966000013', 'FUNiX Vocational', 'testsite', 4); pro(e1, 'Mai Anh Tuấn', '0966000014', 'Easy IELTS', 'landing', 0);
extras(me);
d.runJobs();
d.broadcast({ title: 'Họp đội chiều thứ Sáu', body: 'Mời các đại sứ tham gia họp trực tuyến lúc 15h.', segment: { upline_code: me.code } }, 'demo');
console.log(`\nĐã tạo dữ liệu demo.\n  Cổng đại sứ: http://localhost:3000/agent.html  (đăng nhập ${me.code} / ${PW})\n  Admin:       http://localhost:3000/admin/\n`);
