// Business rules that the PRD leaves as parameters. Stored in data/settings.json so Admin can tune them.
const store = require('./store');

const DEFAULTS = {
  // Agent Status Layer (days since last PAID order). PRD: New / Core / At-risk / Inactive / Churned.
  status: { newWindowDays: 30, atRiskDays: 30, inactiveDays: 60, churnedDays: 180 },
  contactStaleDays: 7, // PRD: noti sau x ngày chưa đăng ký mã
  dueSoonHours: 6, // PRD: noti trước 6h khi đơn đến hạn
  leadExpiryDays: 30,
  depositDueDays: 7,
  concentrationAlert: 0.5,
  defaultGoalMonthly: 5000000, // mục tiêu hoa hồng tháng mặc định của đại sứ (VND)
};
const LEVELS = {
  0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered',
  5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted',
};
const PRODUCT_GROUPS = { icanconnect: 'ICAN', hocmai: 'HOCMAI', funix: 'FUNIX' };
// Cấp độ khách hàng tiềm năng (Kho Contact Tuyển sinh). Mark chốt L0 và L5; L1 đến L4 và L6 là giả định, chờ xác nhận.
const CUSTOMER_LEVELS = {
  0: 'Mới đăng ký', 1: 'Đã liên hệ', 2: 'Đã tư vấn', 3: 'Đã hẹn học thử', 4: 'Đang học thử hoặc làm test',
  5: 'Hoàn thành học thử hoặc đánh giá năng lực', 6: 'Đã mua',
};
const PARTNER_MODELS = {
  fullstack: 'Fullstack Partner', affiliate_admission: 'Affiliate Tuyển sinh',
  affiliate_recruit: 'Affiliate Tuyển dụng', kol: 'KOL / Content', school_b2b: 'School / B2B',
};

function settings() {
  const s = store.read('settings', {});
  return {
    ...DEFAULTS, ...s,
    status: { ...DEFAULTS.status, ...(s.status || {}) },
  };
}
module.exports = { DEFAULTS, LEVELS, CUSTOMER_LEVELS, PRODUCT_GROUPS, PARTNER_MODELS, settings };
