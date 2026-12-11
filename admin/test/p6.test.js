const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.AMS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ams-p6-'));
const portal = require('../lib/portal');

const agent = (code) => ({ code, affiliate_link: `https://ams.galaxyedu.vn/r/${code}` });

test('link bán hàng: 9 sản phẩm, mỗi sản phẩm một link khác nhau', () => {
  const { general, items } = portal.salesLinks(agent('GE-10021'));
  assert.equal(general, 'https://ams.galaxyedu.vn/r/GE-10021');
  assert.equal(items.length, 9);
  assert.equal(new Set(items.map((i) => i.url)).size, 9);
  assert.deepEqual(items.map((i) => i.name), ['SpeakWell', 'Easy IELTS', 'Easy PASS', 'Easy SPEAK', 'Narra', 'Test Prep', 'Tutoring', 'FUNiX Vocational', 'FUNiX Mentor']);
  assert.equal(items.find((i) => i.key === 'narra').brand, 'ICAN');
  assert.equal(items.find((i) => i.key === 'tutoring').brand, 'HOCMAI');
  assert.equal(items.find((i) => i.key === 'funixmentor').brand, 'FUNIX');
  assert.ok(items.every((i) => i.custom === false));
});
test('link bán hàng: admin nhập link đích, hệ thống gắn mã Đại sứ', () => {
  portal.savePortal({ sales_links: { speakwell: 'https://speakwell.example/dk?x=1', easypass: 'https://ep.example/{code}/go' } });
  const a = portal.salesLinks(agent('GE-10021')).items, b = portal.salesLinks(agent('GE-10022')).items;
  assert.equal(a[0].url, 'https://speakwell.example/dk?x=1&ref=GE-10021');
  assert.equal(b[0].url, 'https://speakwell.example/dk?x=1&ref=GE-10022');
  assert.equal(a[2].url, 'https://ep.example/GE-10021/go');
  assert.equal(a[0].custom, true); assert.equal(a[1].custom, false);
  assert.equal(portal.salesLinkOf(agent('GE-10021'), 'speakwell'), a[0].url);
  assert.equal(portal.salesLinkOf(agent('GE-10021'), 'khong-co'), 'https://ams.galaxyedu.vn/r/GE-10021');
});
test('link bán hàng: từ chối link không phải http(s), xoá được bằng chuỗi rỗng', () => {
  assert.throws(() => portal.savePortal({ sales_links: { narra: 'javascript:alert(1)' } }), /http/);
  portal.savePortal({ sales_links: { speakwell: '' } });
  assert.equal(portal.salesLinks(agent('GE-10021')).items[0].custom, false);
  assert.equal(portal.portalConfig().sales_links.easypass, 'https://ep.example/{code}/go');
});
