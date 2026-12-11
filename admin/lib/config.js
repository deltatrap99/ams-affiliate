// Business rules that the PRD leaves as parameters. Stored in data/settings.json so Admin can tune them.
const store = require('./store');

const DEFAULTS = {
  // Agent Status Layer (days since last PAID order). PRD: New / Core / At-risk / Inactive / Churned.
  status: { newWindowDays: 30, atRiskDays: 30, inactiveDays: 60, churnedDays: 180 },
  // Commission = amount * baseRate * coefByMonths[months]. PRD: "bảng hệ số tháng" - values pending confirmation.
  commission: { baseRate: 0.10, coefByMonths: { 1: 1, 3: 1, 6: 1, 12: 1 }, needsConfirmation: true },
  leadExpiryDays: 30,
  depositDueDays: 7,
  concentrationAlert: 0.5,
};
const LEVELS = {
  0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered',
  5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted',
};
const PRODUCT_GROUPS = { funix: 'FUNiX', hocmai: 'HOCMAI', icanconnect: 'ICANCONNECT' };
const PARTNER_MODELS = {
  fullstack: 'Fullstack Partner', affiliate_admission: 'Affiliate Tuyển sinh',
  affiliate_recruit: 'Affiliate Tuyển dụng', kol: 'KOL / Content', school_b2b: 'School / B2B',
};

function settings() {
  const s = store.read('settings', {});
  return {
    ...DEFAULTS, ...s,
    status: { ...DEFAULTS.status, ...(s.status || {}) },
    commission: { ...DEFAULTS.commission, ...(s.commission || {}), coefByMonths: { ...DEFAULTS.commission.coefByMonths, ...((s.commission || {}).coefByMonths || {}) } },
  };
}
module.exports = { DEFAULTS, LEVELS, PRODUCT_GROUPS, PARTNER_MODELS, settings };
