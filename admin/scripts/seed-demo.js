// Dữ liệu demo để xem thử AMS 2.0 trên máy local: `cd admin && npm run demo`
// Chỉ chạy khi chưa có đơn hàng nào (không ghi đè dữ liệu thật). Thêm --force để bỏ qua kiểm tra.
const store = require('../lib/store');
require('../lib/seed').seed();
const d = require('../lib/domain');
if (store.read('orders').length && !process.argv.includes('--force')) { console.log('Đã có dữ liệu đơn hàng, bỏ qua seed demo (dùng --force để ép).'); process.exit(0); }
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
sale(n1, 'Khách C', '0988000003', { product_id: 'gr-vn-1' }); sale(n1, 'Khách D', '0988000004', { product_id: 'gr-vn-1' });
sale(n2, 'Khách E', '0988000005', { product_id: 'gr-vn-1' }); sale(e1, 'Khách F', '0988000006', { product_id: 'gr-vn-1' });
d.createContact({ name: 'Trần Hoàng Nam', phone: '0977000001', upline_code: me.code });
d.createContact({ name: 'Vũ Mai Lan', phone: '0977000002', upline_code: me.code });
const cs = store.read('contacts'); cs[0].created_at = new Date(Date.now() - 24 * 86400000).toISOString(); store.write('contacts', cs);
d.runJobs();
d.broadcast({ title: 'Họp đội chiều thứ Sáu', body: 'Mời các đại sứ tham gia họp trực tuyến lúc 15h.', segment: { upline_code: me.code } }, 'demo');
console.log(`\nĐã tạo dữ liệu demo.\n  Cổng đại sứ: http://localhost:3000/agent.html  (đăng nhập ${me.code} / ${PW})\n  Admin:       http://localhost:3000/admin/\n`);
