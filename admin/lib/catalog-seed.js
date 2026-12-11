// Danh mục + bảng hệ số sản phẩm. Nguồn: "Hệ số sản phẩm bán mới T12/2026" (áp dụng Đại sứ Giáo dục)
// và ICANCONNECT_Danh mục sản phẩm (update 30/09/2026, CTKM 11-14/12/2026, giá niêm yết).
const G = { ICC: 'icanconnect', HMO: 'hocmai', FNX: 'funix' };
// [id, group, category, name, form, coef, total_rate(%)|null]
const LINES = [
  ['icc-easy-ielts', G.ICC, 'Testprep English', 'Easy IELTS', 'Live Class', 0.926, 25],
  ['icc-ielts-assess', G.ICC, 'Testprep English', 'IELTS Online Assessment', 'Self-learn', 0.926, 25],
  ['icc-ielts-video', G.ICC, 'Testprep English', 'Easy IELTS Video', 'Self-learn', 0.926, 25],
  ['icc-sw-getready', G.ICC, 'General English', 'SpeakWell Get Ready', 'Live Class', 0.74, 20],
  ['icc-sw-hero', G.ICC, 'General English', 'SpeakWell Hero', 'Live Class', 0.74, 20],
  ['icc-sw-teens', G.ICC, 'General English', 'SpeakWell For Teens', 'Live Class', 0.74, 20],
  ['icc-easy-pass', G.ICC, 'General English', 'Easy PASS', 'Live Class', 1.0, 27],
  ['icc-easy-speak', G.ICC, 'General English', 'Easy SPEAK for Adults', 'Live Class', 0.74, 20],
  ['icc-narra', G.ICC, 'Narra', 'Narra', 'Self-learn', null, null],
  ['icc-milo', G.ICC, 'General English', 'English Adventure Milo', 'Self-learn', 1.0, 27],
  ['icc-public-speaking', G.ICC, 'General English', 'Public Speaking', 'Self-learn', 1.0, 27],
  ['hmo-mass-self', G.HMO, 'Tutoring Mass (Topclass)', 'Học chủ động, Phòng luyện', 'Self-learn', 1.0, 27],
  ['hmo-mass-live', G.HMO, 'Tutoring Mass (Topclass)', 'Lớp Tương tác', 'Live', 1.0, 27],
  ['hmo-tutor-culture', G.HMO, 'Tutoring 1:1 (Topclass)', 'Gia sư văn hóa', 'Live 1:1 + Self-learn', 0.6, 16],
  ['hmo-tutor-language', G.HMO, 'Tutoring 1:1 (Topclass)', 'Gia sư ngoại ngữ', 'Live 1:1', 0.6, 16],
  ['hmo-tutor-coding', G.HMO, 'Tutoring 1:1 (Topclass)', 'Chương trình Coding', 'Live 1:1', 0.6, 16],
  ['hmo-testprep', G.HMO, 'Testprep (HM10, TopUni)', 'Toàn bộ (trừ sản phẩm liên quan kì thi V-ACT)', 'Live 1:1 + Self-learn', 0.74, 20],
  ['fnx-mentor', G.FNX, 'FUNiX Mentor 1:1', 'Mentor Ngoại ngữ; Mentor CNTT', 'Live 1:1', 0.6, 16],
  ['fnx-vocational', G.FNX, 'FUNiX Vocational', 'AI Agent; xUP-DATA; xUP-AI; Software Engineering', 'Live + Self-learn', 0.6, 16],
  ['fnx-lienket', G.FNX, 'FUNiX - liên kết', 'Chứng chỉ nghiệp vụ sư phạm', 'n/a', null, null],
  ['fnx-hsk', G.FNX, 'FUNiX Ngoại ngữ', 'HSK lớp nhóm', 'Live 1:x', 0.59, 16],
];
// Biến thể có giá niêm yết đã biết (CTKM 11-14/12/2026). Các line còn lại nhập qua Import CSV hoặc nhập tay khi tạo đơn.
const GR = (suffix, label, p) => [
  [`gr-${suffix}-1`, `Get Ready 1 - ${label}`, p, 40], [`gr-${suffix}-2`, `Get Ready 2 - ${label}`, p, 40], [`gr-${suffix}-3`, `Get Ready 3 - ${label}`, p, 40],
  [`gr-${suffix}-12`, `Get Ready 1+2 - ${label}`, p * 2, 80], [`gr-${suffix}-23`, `Get Ready 2+3 - ${label}`, p * 2, 80], [`gr-${suffix}-123`, `Get Ready 1+2+3 - ${label}`, p * 3, 120],
];
const HERO = (suffix, label, per) => [
  ['b', 'Beginners', 48], ['s', 'Starters', 75], ['m', 'Movers', 96], ['f', 'Flyers', 96], ['bs', 'Beginners+Starters', 123], ['sm', 'Starters+Movers', 171],
  ['mf', 'Movers+Flyers', 192], ['bsm', 'Beginners+Starters+Movers', 219], ['smf', 'Starters+Movers+Flyers', 267], ['bsmf', 'Beginners+Starters+Movers+Flyers', 315],
].map(([k, n, ses]) => [`hero-${suffix}-${k}`, `Hero ${n} - ${label}`, per * ses, ses]);
const VARIANTS = [
  ...GR('vn', '1:1 GV Việt Nam', 8720000), ...GR('ph', '1:1 GV Philippines', 10400000), ...GR('nat', '1:1 GV Native', 36000000), ...GR('nat2', '1:1 GV Native 2', 22000000),
  ...HERO('vn', '1:1 GV Việt Nam', 218000), ...HERO('ph', '1:1 GV Philippines', 260000),
].map(([id, name, price, sessions]) => ({ id, line_id: id.startsWith('gr') ? 'icc-sw-getready' : 'icc-sw-hero', name, price, sessions }));

// Sản phẩm (nhóm dòng SP) hiển thị theo từng thương hiệu. Mark chốt 9 sản phẩm; Milo, Public Speaking, HSK và FUNiX liên kết
// chưa có trong danh sách của Mark nên tạm xếp vào sản phẩm gần nhất (giả định, chờ xác nhận).
const FAMILY = {
  'icc-easy-ielts': 'Easy IELTS', 'icc-ielts-assess': 'Easy IELTS', 'icc-ielts-video': 'Easy IELTS',
  'icc-sw-getready': 'SpeakWell', 'icc-sw-hero': 'SpeakWell', 'icc-sw-teens': 'SpeakWell', 'icc-milo': 'SpeakWell', 'icc-public-speaking': 'SpeakWell',
  'icc-easy-pass': 'Easy PASS', 'icc-easy-speak': 'Easy SPEAK', 'icc-narra': 'Narra',
  'hmo-mass-self': 'Tutoring', 'hmo-mass-live': 'Tutoring', 'hmo-tutor-culture': 'Tutoring', 'hmo-tutor-language': 'Tutoring', 'hmo-tutor-coding': 'Tutoring', 'hmo-testprep': 'Test Prep',
  'fnx-mentor': 'FUNiX Mentor', 'fnx-hsk': 'FUNiX Mentor', 'fnx-vocational': 'FUNiX Vocational', 'fnx-lienket': 'FUNiX Vocational',
};
// Thứ tự hiển thị: [thương hiệu, [sản phẩm...]]
const FAMILIES = [[G.ICC, ['SpeakWell', 'Easy IELTS', 'Easy PASS', 'Easy SPEAK', 'Narra']], [G.HMO, ['Test Prep', 'Tutoring']], [G.FNX, ['FUNiX Vocational', 'FUNiX Mentor']]];
const familyOf = (lineId) => FAMILY[lineId] || null;

const TABLE = {
  period: '2026-12', applies_to: 'edu_ambassador', base_rate: 27,
  note: 'Hệ số sản phẩm bán mới tháng 12/2026 - áp dụng Đại sứ Giáo dục. Tổng % hoa hồng = 27% x hệ số (làm tròn theo bảng).',
  lines: Object.fromEntries(LINES.map((l) => [l[0], { coef: l[5], total_rate: l[6] }])),
};
const lineObjs = () => LINES.map(([id, group, category, name, form]) => ({ id, group, category, name, form, active: true }));
module.exports = { lineObjs, VARIANTS, TABLE, FAMILY, FAMILIES, familyOf };
