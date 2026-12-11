// ICAN Learning Platform trong cổng đại sứ: tạo tài khoản học, kho tài khoản và thông tin học tập.
// Chế độ giả lập: tài khoản được lưu trong data/ican_accounts.json với trạng thái "chờ đồng bộ",
// chưa gọi API thật của ICAN. Khi có API, chỉ cần thay createAccount() và learningOf().
const store = require('./store');
const { hashPassword } = require('./auth');

const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const normPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^84/, '0');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENDERS = { male: 'Nam', female: 'Nữ', other: 'Khác' };
// Link đăng nhập mua khoá học hoặc học tập theo sản phẩm. Admin có thể ghi đè trong settings.json (ican_links).
const DEFAULT_LINKS = [
  { key: 'speakwell', name: 'SpeakWell', url: 'https://ican.vn', tone: 'blue' },
  { key: 'easyspeak', name: 'Easy SPEAK', url: 'https://easyspeak.ican.vn', tone: 'violet' },
  { key: 'easyielts', name: 'Easy IELTS', url: 'https://ican.vn', tone: 'green' },
  { key: 'easypass', name: 'Easy PASS', url: 'https://ican.vn', tone: 'amber' },
];
const links = () => { const s = store.read('settings', {}); return Array.isArray(s.ican_links) && s.ican_links.length ? s.ican_links : DEFAULT_LINKS; };

const view = (x) => ({
  id: x.id, username: x.username, first_name: x.first_name, last_name: x.last_name, full_name: `${x.last_name} ${x.first_name}`.trim(),
  dob: x.dob, gender: x.gender, gender_name: GENDERS[x.gender] || '', email: x.email, phone: x.phone, dial_code: x.dial_code || '+84',
  province: x.province, address: x.address, rep_name: x.rep_name, rep_email: x.rep_email, rep_phone: x.rep_phone,
  status: x.status, created_at: x.created_at, learning: x.learning || [],
});

function listAccounts(agentId) {
  return store.read('ican_accounts').filter((x) => x.agent_id === agentId).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(view);
}

function createAccount(input = {}, agentId) {
  const s = (k) => String(input[k] || '').trim();
  const need = [['first_name', 'Tên'], ['last_name', 'Họ'], ['dob', 'Ngày sinh'], ['gender', 'Giới tính'], ['email', 'Email'], ['phone', 'Số điện thoại'], ['password', 'Mật khẩu'], ['province', 'Tỉnh / Thành phố'], ['rep_name', 'Tên người đại diện'], ['rep_email', 'Email người đại diện'], ['rep_phone', 'Số điện thoại người đại diện']];
  for (const [k, l] of need) if (!s(k)) throw bad(`Vui lòng nhập ${l}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s('dob')) || s('dob') > new Date().toISOString().slice(0, 10)) throw bad('Ngày sinh không hợp lệ');
  if (!GENDERS[s('gender')]) throw bad('Giới tính không hợp lệ');
  const email = s('email').toLowerCase(), repEmail = s('rep_email').toLowerCase();
  if (!EMAIL.test(email)) throw bad('Email không hợp lệ');
  if (!EMAIL.test(repEmail)) throw bad('Email người đại diện không hợp lệ');
  const phone = normPhone(input.phone), repPhone = normPhone(input.rep_phone);
  if (phone.length < 9 || phone.length > 11) throw bad('Số điện thoại không hợp lệ');
  if (repPhone.length < 9 || repPhone.length > 11) throw bad('Số điện thoại người đại diện không hợp lệ');
  if (String(input.password).length < 8) throw bad('Mật khẩu tối thiểu 8 ký tự');
  if (input.password_confirm != null && String(input.password_confirm) !== String(input.password)) throw bad('Mật khẩu xác nhận không khớp');
  const list = store.read('ican_accounts');
  if (list.some((x) => x.email === email)) throw bad('Email này đã có tài khoản ICAN Learning', 409);
  if (list.some((x) => x.phone === phone)) throw bad('Số điện thoại này đã có tài khoản ICAN Learning', 409);
  let username; do { username = 'icl' + String(Math.floor(100000 + Math.random() * 900000)); } while (list.some((x) => x.username === username));
  const acc = {
    id: store.uid('icl'), agent_id: agentId, username, first_name: s('first_name'), last_name: s('last_name'), dob: s('dob'), gender: s('gender'),
    email, phone, dial_code: '+84', province: s('province'), address: s('address'), rep_name: s('rep_name'), rep_email: repEmail, rep_phone: repPhone,
    password_hash: hashPassword(input.password), status: 'pending_sync', created_at: new Date().toISOString(), learning: [],
  };
  list.push(acc); store.write('ican_accounts', list);
  return view(acc);
}

module.exports = { listAccounts, createAccount, links, GENDERS, DEFAULT_LINKS };
