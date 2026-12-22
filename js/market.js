/* ============================================================
   da Cecot — Pasta & Market: what is left of each pre-order pasta this week,
   and the word count on the specialty request.

   The numbers come from the server each time the page opens (lib/market/
   checkout.js, stockNow), never from the build: a page built on Tuesday must
   not say what was left on Tuesday. If they cannot be read the bars stay
   hidden and the "Pre-order by Sunday" line stands on its own; the server
   still refuses an order past the limit.
   ============================================================ */
(function () {
  'use strict';
  var preview = document.documentElement.hasAttribute('data-preview') || !!document.querySelector('.preview-bar');
  var bars = document.querySelectorAll('[data-stock]');

  function leftText(unit, left, limit) {
    var kg = function (n) { return Math.round(n / 10) / 100; };
    return unit === 'kg' ? kg(left) + ' of ' + kg(limit) + ' kg left' : left + ' of ' + limit + ' left';
  }
  function buttons(name) {
    return Array.prototype.filter.call(document.querySelectorAll('[data-product]'), function (b) { return b.tagName === 'BUTTON' && b.getAttribute('data-product') === name; });
  }
  function draw(r) {
    window.dacecotMarket = r;
    Array.prototype.forEach.call(bars, function (box) {
      var name = box.getAttribute('data-stock'), it = r.items && r.items[name];
      if (!it || !it.pickup) return;
      var limit = it.pickup.limit, left = it.pickup.left, out = left <= 0;
      var fill = box.querySelector('[data-stock-fill]'), text = box.querySelector('[data-stock-text]');
      fill.style.width = (limit > 0 ? Math.round(left / limit * 100) : 0) + '%';
      text.textContent = out ? 'Sold out this week' : leftText(it.unit, left, limit);
      box.classList.toggle('stock--out', out);
      box.hidden = false;
      buttons(name).forEach(function (b) {
        if (!b.dataset.label) b.dataset.label = b.textContent;
        b.disabled = out;
        b.textContent = out ? 'Sold out this week' : b.dataset.label;
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-cutoff]'), function (n) { n.textContent = r.cutoff_label; });
  }
  function load() {
    return fetch('/api/send', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ action: 'market_stock', preview: preview })
    }).then(function (r) { return r.json(); }).then(function (r) { if (r && r.success === true) draw(r); }).catch(function () { /* bars stay hidden */ });
  }
  if (bars.length) {
    load();
    // An order was just sent, or the guest came back to an old tab.
    document.addEventListener('dacecot:ordered', load);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  }

  /* The 300-word limit on a specialty request. */
  var notes = document.querySelector('[data-word-limit]'), count = document.querySelector('[data-word-count]');
  if (notes && count) {
    var max = Number(notes.getAttribute('data-word-limit'));
    var update = function () {
      var n = notes.value.trim() ? notes.value.trim().split(/\s+/).length : 0;
      count.textContent = n + ' of ' + max + ' words';
      notes.setCustomValidity(n > max ? 'Please keep your notes to ' + max + ' words.' : '');
    };
    notes.addEventListener('input', update);
    update();
  }
})();
