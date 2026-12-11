const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-sl-'));
const store = require('../lib/store');
const portal = require('../lib/portal');
const agent = { code: 'GE-10099', affiliate_link: 'https://ams.galaxyedu.vn/r/GE-10099' };

test('each product gets its own sales link with the agent code', () => {
  store.write('portal', {});
  const links = portal.agentSalesLinks(agent);
  assert.equal(links.length, portal.SALES_PRODUCTS.length);
  assert.equal(new Set(links.map((l) => l.url)).size, links.length, 'links are distinct');
  assert.ok(links.every((l) => l.url.includes('GE-10099')));
  portal.savePortal({ sales_links: { ref_param: 'aff', products: { speakwell: { url: 'https://ican.vn/speakwell?x=1' }, narra: { visible: false } } } });
  const after = portal.agentSalesLinks(agent);
  const sw = after.find((l) => l.key === 'speakwell');
  const u = new URL(portal.salesTarget(agent, 'speakwell').url);
  assert.equal(u.searchParams.get('aff'), 'GE-10099'); assert.equal(u.searchParams.get('x'), '1'); assert.equal(u.searchParams.get('utm_campaign'), 'speakwell'); assert.ok(sw.landing);
  assert.ok(!after.some((l) => l.key === 'narra'));
  assert.throws(() => portal.savePortal({ sales_links: { products: { speakwell: { url: 'ican.vn' } } } }), /http/);
  assert.throws(() => portal.savePortal({ sales_links: { ref_param: 'a b' } }), /tham số/);
});

test('redirect target and click log', () => {
  store.write('portal', {}); store.write('link_clicks', []);
  const a = { id: 'ag-1', code: 'GE-10099', affiliate_link: 'https://ams.galaxyedu.vn/r/GE-10099' };
  const t0 = portal.salesTarget(a, 'easy-ielts');
  assert.equal(t0.landing, false); assert.match(t0.url, /^\/dang-ky-tu-van\.html\?ref=GE-10099&p=easy-ielts$/);
  portal.savePortal({ sales_links: { products: { 'easy-ielts': { url: 'https://ican.vn/ielts' } } } });
  const t1 = portal.salesTarget(a, 'easy-ielts');
  assert.equal(new URL(t1.url).searchParams.get('ref'), 'GE-10099');
  assert.equal(portal.salesTarget(a, 'nope'), null);
  portal.logClick(a, 'easy-ielts'); portal.logClick(a, 'easy-ielts');
  const l = portal.agentSalesLinks(a).find((x) => x.key === 'easy-ielts');
  assert.equal(l.clicks_30d, 2); assert.equal(l.url, 'https://ams.galaxyedu.vn/r/GE-10099?p=easy-ielts'); assert.ok(l.landing);
});
