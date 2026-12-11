/* Bảo vệ các trang nội dung của cổng: dùng phiên đăng nhập thật của Đại sứ (/api/agent). */
(function () {
  var root = document.documentElement;
  root.style.visibility = 'hidden';
  var reveal = function () { root.style.visibility = ''; };
  setTimeout(reveal, 4000); // không bao giờ để trang trắng nếu mạng chậm
  fetch('/api/agent/me', { credentials: 'same-origin' }).then(function (r) {
    if (r.status === 401) { location.replace('/agent.html'); return null; }
    return r.ok ? r.json() : null; // không có backend (bản xem trước tĩnh) → vẫn hiển thị nội dung
  }).then(function (me) {
    if (me) fill(me);
    reveal();
  }).catch(reveal);

  function fill(me) {
    var ini = String(me.name || '?').trim().split(/\s+/).slice(-2).map(function (w) { return w[0]; }).join('').toUpperCase();
    var LV = { 0: 'Lead', 1: 'Connected', 2: 'Contacted', 3: 'Confirmed', 4: 'Registered', 5: 'Consideration', 6: 'Pre-active', 7: 'Active', 8: 'Team Builder', 9: 'Promoted' };
    var set = function (sel, t) { document.querySelectorAll(sel).forEach(function (e) { e.textContent = t; }); };
    window.addEventListener('DOMContentLoaded', apply); if (document.readyState !== 'loading') apply();
    function apply() {
      set('#avatarTrigger, .pd-avatar', ini); set('.pd-name', me.name); set('.pd-tier', 'L' + me.level + ' ' + (LV[me.level] || ''));
      document.querySelectorAll('.pd-meta').forEach(function (e) { e.innerHTML = ''; e.appendChild(document.createTextNode('Mã đại sứ: ' + me.code + ' · ')); var s = document.createElement('span'); s.className = 'pd-status'; s.textContent = me.link_active ? 'Đang hoạt động' : 'Chưa kích hoạt'; e.appendChild(s); });
    }
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('.pd-logout'); if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    fetch('/api/agent/auth/logout', { method: 'POST', credentials: 'same-origin' }).finally(function () {
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('ams_a_') === 0) localStorage.removeItem(k); });
      location.replace('/agent.html');
    });
  }, true);
})();
