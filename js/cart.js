/* ============================================================
   da Cecot — the cart on the delivery + cart PREVIEW page.

   Loaded only by the preview (lib/preview/shop-page.js, served to a signed-in
   site manager). Several pastas in one order: add from a tile, change the
   quantities in the cart, choose pickup or delivery, then review. The review
   is the server's answer (lib/delivery/cart.js): the same checks a real order
   gets and Uber's live fee for the address, with nothing placed, emailed or
   charged. No number shown here is worked out in the browser except the
   running subtotal, and that only when every pasta has a price.
   ============================================================ */
(function () {
  'use strict';
  var root = document.querySelector('[data-cart]');
  if (!root) return;

  var cfg = {};
  try { cfg = JSON.parse(document.getElementById('cart-config').textContent) || {}; } catch (e) { cfg = {}; }
  var PRICES = cfg.prices || {}, HOURS = cfg.hours || {}, CLOSED = cfg.closed || [];
  var FIRST_SUN = !!cfg.firstSundayClosed, MAX = cfg.maxQty || 20, KEY = 'dacecot_cart_preview';

  function $(sel, el) { return (el || root).querySelector(sel); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function price(name) { var n = PRICES[name]; return typeof n === 'number' && n > 0 ? n : null; }

  /* ---- the cart itself: [{ item, quantity }], kept across page loads ---- */
  var cart = [];
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(saved)) cart = saved.filter(function (l) { return l && typeof l.item === 'string' && l.item && l.quantity >= 1 && l.quantity <= MAX; });
  } catch (e) { cart = []; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }
  function count() { return cart.reduce(function (s, l) { return s + l.quantity; }, 0); }
  function find(name) { for (var i = 0; i < cart.length; i++) if (cart[i].item === name) return cart[i]; return null; }

  var countEl = document.querySelector('[data-cart-count]');
  var openBtn = document.querySelector('[data-cart-open]');
  var linesEl = $('[data-cart-lines]'), emptyEl = $('[data-cart-empty]'), sumEl = $('[data-cart-sum]');
  var checkoutBtn = $('[data-cart-checkout]'), titleEl = $('[data-cart-title]');
  var form = $('[data-cart-form]'), errEl = $('[data-cart-error]'), reviewBtn = $('[data-cart-review]');
  var toast = document.querySelector('[data-cart-added]'), toastTimer = null;

  function renderCount() {
    var n = count();
    if (countEl) { countEl.textContent = String(n); countEl.hidden = n === 0; }
    if (openBtn) openBtn.setAttribute('aria-label', n ? 'Open your cart, ' + n + (n === 1 ? ' item' : ' items') : 'Open your cart');
  }

  function line(l) {
    var li = el('li', 'cart__line');
    li.appendChild(el('span', 'cart__name', l.item));
    var unit = price(l.item);
    li.appendChild(el('span', 'cart__line-total', unit == null ? '' : money(unit * l.quantity)));
    li.appendChild(el('span', 'cart__price', unit == null ? 'Price not set yet' : money(unit) + ' each'));
    li.appendChild(el('span', ''));
    var qty = el('span', 'cart__qty');
    var minus = el('button', '', '−'); minus.type = 'button'; minus.setAttribute('aria-label', 'One less ' + l.item);
    var out = el('output', '', String(l.quantity)); out.setAttribute('aria-label', 'Quantity of ' + l.item);
    var plus = el('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', 'One more ' + l.item);
    minus.disabled = l.quantity <= 1; plus.disabled = l.quantity >= MAX;
    minus.addEventListener('click', function () { setQty(l.item, l.quantity - 1, 'minus'); });
    plus.addEventListener('click', function () { setQty(l.item, l.quantity + 1, 'plus'); });
    qty.appendChild(minus); qty.appendChild(out); qty.appendChild(plus);
    li.appendChild(qty);
    var rm = el('button', 'cart__remove', 'Remove'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + l.item);
    rm.addEventListener('click', function () { cart = cart.filter(function (x) { return x.item !== l.item; }); changed(); if (titleEl) titleEl.focus(); });
    li.appendChild(rm);
    li.setAttribute('data-item', l.item);
    return li;
  }

  function renderCart() {
    linesEl.textContent = '';
    cart.forEach(function (l) { linesEl.appendChild(line(l)); });
    var has = cart.length > 0;
    emptyEl.hidden = has;
    checkoutBtn.hidden = !has;
    sumEl.textContent = '';
    if (has) {
      var all = cart.every(function (l) { return price(l.item) != null; });
      if (all) {
        sumEl.appendChild(document.createTextNode('Subtotal '));
        sumEl.appendChild(el('strong', '', money(cart.reduce(function (s, l) { return s + price(l.item) * l.quantity; }, 0))));
      } else {
        sumEl.textContent = 'Pasta prices are not set yet, so there is no subtotal to show.';
      }
    }
  }
  function changed() { save(); renderCount(); renderCart(); }
  function setQty(name, q, which) {
    var l = find(name); if (!l) return;
    l.quantity = Math.max(1, Math.min(MAX, q));
    changed();
    // The list was rebuilt, so put the focus back on the button just used.
    var row = null;
    linesEl.querySelectorAll('.cart__line').forEach(function (r) { if (r.getAttribute('data-item') === name) row = r; });
    if (row) {
      var btns = row.querySelectorAll('.cart__qty button');
      var b = which === 'minus' ? btns[0] : btns[1];
      if (b && b.disabled) b = which === 'minus' ? btns[1] : btns[0];
      if (b) b.focus();
    }
  }
  function add(name) {
    var l = find(name);
    if (l) l.quantity = Math.min(MAX, l.quantity + 1); else cart.push({ item: name, quantity: 1 });
    changed();
    if (toast) {
      toast.textContent = name + ' added to your cart.';
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.hidden = true; }, 2600);
    }
  }

  /* ---- the dialog: three steps (cart, checkout, review) ---- */
  var opener = null;
  function show(step) {
    root.querySelectorAll('[data-cart-step]').forEach(function (s) { s.hidden = s.getAttribute('data-cart-step') !== step; });
    if (titleEl) {
      titleEl.textContent = step === 'checkout' ? 'Checkout' : step === 'review' ? 'Your order' : 'Your cart';
      titleEl.focus();
    }
    var panel = $('.order-modal__panel'); if (panel) panel.scrollTop = 0;
  }
  function open(step) {
    opener = document.activeElement;
    renderCart();
    root.hidden = false;
    document.body.classList.add('nav-open');
    show(step || 'cart');
  }
  function close() {
    root.hidden = true;
    document.body.classList.remove('nav-open');
    if (opener && opener.focus) opener.focus();
  }
  if (openBtn) openBtn.addEventListener('click', function () { open('cart'); });
  root.querySelectorAll('[data-cart-close]').forEach(function (b) { b.addEventListener('click', close); });
  root.querySelectorAll('[data-cart-back]').forEach(function (b) { b.addEventListener('click', function () { show('cart'); }); });
  document.addEventListener('keydown', function (e) {
    if (root.hidden) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    // Keep the Tab key inside the open dialog.
    var f = Array.prototype.filter.call(root.querySelectorAll('button, input, select, textarea'), function (n) {
      return !n.disabled && n.offsetParent !== null;
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  document.querySelectorAll('[data-cart-add]').forEach(function (b) {
    b.addEventListener('click', function () { add(b.getAttribute('data-product') || 'Pasta'); });
  });
  checkoutBtn.addEventListener('click', function () { if (cart.length) { errEl.textContent = ''; show('checkout'); } });

  /* ---- checkout: pickup or delivery, day and time ---- */
  var fulfil = form.querySelectorAll('[name="fulfillment"]');
  var delBox = $('[data-cart-delivery]');
  var dayIn = form.querySelector('[name="day"]'), timeIn = form.querySelector('[name="time"]');
  var whenNote = $('[data-cart-when-note]');
  function isDelivery() { for (var i = 0; i < fulfil.length; i++) if (fulfil[i].checked && fulfil[i].value === 'delivery') return true; return false; }
  function word() { return isDelivery() ? 'delivery' : 'pickup'; }
  function applyFulfil() {
    var del = isDelivery();
    delBox.hidden = !del;
    ['delivery_address', 'delivery_postal'].forEach(function (n) { var f = form.querySelector('[name="' + n + '"]'); if (f) f.required = del; });
    $('[data-cart-day-label]').textContent = del ? 'Day of delivery' : 'Day of pickup';
    $('[data-cart-time-label]').textContent = del ? 'Delivery time' : 'Pickup time';
    updateTimes();
  }
  function fmt(m) {
    var h = Math.floor(m / 60), mm = m % 60, ap = h < 12 ? 'AM' : 'PM', hh = h % 12;
    if (hh === 0) hh = 12;
    return hh + ':' + String(mm).padStart(2, '0') + ' ' + ap;
  }
  function setTimes(label, note) {
    timeIn.textContent = '';
    var o = el('option', '', label); o.value = '';
    timeIn.appendChild(o);
    timeIn.disabled = true;
    whenNote.textContent = note;
  }
  function updateTimes() {
    var v = dayIn.value;
    if (!v) return setTimes('Choose a day first…', 'Fresh pasta is ready Thursday to Sunday, in market hours.');
    if (CLOSED.indexOf(v) > -1) return setTimes('Closed. Choose another day', 'We are closed that day. Please choose another for ' + word() + '.');
    var p = v.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]), dow = d.getDay();
    var firstSun = FIRST_SUN && dow === 0 && d.getDate() <= 7;
    var wins = HOURS[dow] || [];
    if (!wins.length || firstSun) {
      return setTimes('Closed. Choose another day', firstSun
        ? 'We are closed the first Sunday of every month. Please choose another day.'
        : 'No pasta ' + word() + ' that day. Please choose Thursday to Sunday.');
    }
    timeIn.textContent = '';
    var first = el('option', '', 'Select a time'); first.value = '';
    timeIn.appendChild(first);
    wins.forEach(function (w) {
      for (var t = w[0]; t <= w[1]; t += 30) { var o = el('option', '', fmt(t)); o.value = fmt(t); timeIn.appendChild(o); }
    });
    timeIn.disabled = false;
    whenNote.textContent = (isDelivery() ? 'Delivery' : 'Pickup') + ' during market hours on your chosen day.';
  }
  for (var i = 0; i < fulfil.length; i++) fulfil[i].addEventListener('change', applyFulfil);
  var now = new Date();
  dayIn.min = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  dayIn.addEventListener('change', updateTimes);

  /* ---- review: the server's answer, shown as given ---- */
  function prettyDay(iso) {
    var p = String(iso).split('-');
    if (p.length !== 3) return iso;
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' });
  }
  function renderReview(r) {
    var list = $('[data-review-lines]'), totals = $('[data-review-totals]'), when = $('[data-review-when]');
    list.textContent = ''; totals.textContent = '';
    (r.lines || []).forEach(function (l) {
      var li = el('li', 'cart__line');
      li.appendChild(el('span', 'cart__name', l.item + ' × ' + l.quantity));
      li.appendChild(el('span', 'cart__line-total', l.line_cents == null ? '' : money(l.line_cents)));
      li.appendChild(el('span', 'cart__price', l.unit_cents == null ? 'Price not set yet' : money(l.unit_cents) + ' each'));
      list.appendChild(li);
    });
    function row(label, value, total) {
      var dt = el('dt', total ? 'is-total' : '', label), dd = el('dd', total ? 'is-total' : '', value);
      totals.appendChild(dt); totals.appendChild(dd);
    }
    row('Pasta', r.subtotal || 'Prices not set yet');
    if (r.fulfillment === 'delivery') row('Delivery by Uber', r.fee || '');
    if (r.total) row('Total', r.total, true);
    else if (r.fulfillment === 'delivery' && r.fee) row('Total', 'Pasta + ' + r.fee, true);
    var text = (r.fulfillment === 'delivery' ? 'Delivery' : 'Pickup at the market') + ' on ' + prettyDay(r.day) + ' at ' + r.time + '.';
    if (r.fulfillment === 'delivery') {
      text += ' To ' + r.postal + '.';
      if (r.minutes) text += ' Uber estimates about ' + r.minutes + ' minutes once the courier is sent.';
    }
    when.textContent = text;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errEl.textContent = '';
    if (!cart.length) { errEl.textContent = 'Your cart is empty. Add a pasta first.'; return; }
    if (!form.checkValidity()) { form.reportValidity(); return; }
    var payload = { action: 'cart_preview', items: cart, fulfillment: word() };
    new FormData(form).forEach(function (v, k) { if (k !== 'fulfillment') payload[k] = v; });
    var label = reviewBtn.textContent;
    reviewBtn.disabled = true; reviewBtn.textContent = isDelivery() ? 'Asking Uber for the fee…' : 'Checking…';
    fetch('/api/send', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (r && r.success === true) { renderReview(r); show('review'); }
        else errEl.textContent = (r && typeof r.error === 'string' && r.error) || 'The preview could not check that order. Please try again.';
      })
      .catch(function () { errEl.textContent = 'The preview could not check that order. Please try again.'; })
      .finally(function () { reviewBtn.disabled = false; reviewBtn.textContent = label; });
  });

  renderCount();
  renderCart();
  applyFulfil();
})();
