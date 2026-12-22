/* ============================================================
   da Cecot — the cart. Runs on the previews (/preview/…, a signed-in site
   manager) and, once the cart switch is on, on the public Pasta & Market page.

   Add from a tile, change the quantities, choose pickup or delivery and a day,
   review, then pay on Square's own page. The days, the totals, Uber's fee and
   what is left all come from the server (lib/market/). No number shown here is
   worked out in the browser except the running subtotal, and that only when
   every item has a price.
   ============================================================ */
(function () {
  'use strict';
  var root = document.querySelector('[data-cart]');
  if (!root) return;

  var cfg = {};
  try { cfg = JSON.parse(document.getElementById('cart-config').textContent) || {}; } catch (e) { cfg = {}; }
  var PRICES = cfg.prices || {}, SHOP = cfg.shop || 'market', PREVIEW = cfg.mode !== 'live';
  var MAX = cfg.maxQty || 20, TRIAL_MAX = cfg.trialLimit || 1, KEY = 'dacecot_cart_' + (PREVIEW ? 'preview_' : '') + SHOP;

  function $(sel, el) { return (el || root).querySelector(sel); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  /* PRICES = { pasta: [{ size, cents, trial }] } from lib/delivery/price-list.js. */
  function sizes(name) { var o = PRICES[name]; return Array.isArray(o) ? o : []; }
  // A box or a lunch dish comes in one size, '', and its line is kept without one.
  function opt(name, size) { var o = sizes(name); for (var i = 0; i < o.length; i++) if ((o[i].size || '') === (size || '')) return o[i]; return null; }
  function price(name, size) { var o = opt(name, size); return o && typeof o.cents === 'number' && o.cents > 0 ? o.cents : null; }
  function isTrial(l) { var o = opt(l.item, l.size); return !!(o && o.trial); }
  function label(l) { return l.size ? l.item + ', ' + l.size : l.item; }
  function keyOf(l) { return l.item + '|' + (l.size || ''); }

  /* ---- the cart itself: [{ item, size, quantity }], kept across page loads ---- */
  var cart = [];
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(saved)) cart = saved.filter(function (l) { return l && typeof l.item === 'string' && l.item && l.quantity >= 1 && l.quantity <= MAX && (sizes(l.item).length ? !!opt(l.item, l.size) : !l.size); });
  } catch (e) { cart = []; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }
  function count() { return cart.reduce(function (s, l) { return s + l.quantity; }, 0); }
  function find(key) { for (var i = 0; i < cart.length; i++) if (keyOf(cart[i]) === key) return cart[i]; return null; }
  function trials() { return cart.reduce(function (s, l) { return s + (isTrial(l) ? l.quantity : 0); }, 0); }

  var countEl = document.querySelector('[data-cart-count]');
  var openBtn = document.querySelector('[data-cart-open]');
  var linesEl = $('[data-cart-lines]'), emptyEl = $('[data-cart-empty]'), sumEl = $('[data-cart-sum]');
  var checkoutBtn = $('[data-cart-checkout]'), titleEl = $('[data-cart-title]');
  var form = $('[data-cart-form]'), errEl = $('[data-cart-error]'), reviewBtn = $('[data-cart-review]');
  var toast = document.querySelector('[data-cart-added]'), toastTimer = null;
  var payBtn = $('[data-cart-pay]'), payErr = $('[data-cart-pay-error]'), reviewed = null;

  function renderCount() {
    var n = count();
    if (countEl) { countEl.textContent = String(n); countEl.hidden = n === 0; }
    if (openBtn) openBtn.setAttribute('aria-label', n ? 'Open your cart, ' + n + (n === 1 ? ' item' : ' items') : 'Open your cart');
  }

  function line(l) {
    var li = el('li', 'cart__line');
    li.appendChild(el('span', 'cart__name', label(l)));
    var unit = price(l.item, l.size);
    li.appendChild(el('span', 'cart__line-total', unit == null ? '' : money(unit * l.quantity)));
    li.appendChild(el('span', 'cart__price', unit == null ? 'Price not set yet' : money(unit) + ' each'));
    li.appendChild(el('span', ''));
    var qty = el('span', 'cart__qty');
    var minus = el('button', '', '−'); minus.type = 'button'; minus.setAttribute('aria-label', 'One less ' + label(l));
    var out = el('output', '', String(l.quantity)); out.setAttribute('aria-label', 'Quantity of ' + label(l));
    var plus = el('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', 'One more ' + label(l));
    minus.disabled = l.quantity <= 1; plus.disabled = l.quantity >= (isTrial(l) ? TRIAL_MAX : MAX);
    minus.addEventListener('click', function () { setQty(keyOf(l), l.quantity - 1, 'minus'); });
    plus.addEventListener('click', function () { setQty(keyOf(l), l.quantity + 1, 'plus'); });
    qty.appendChild(minus); qty.appendChild(out); qty.appendChild(plus);
    li.appendChild(qty);
    var rm = el('button', 'cart__remove', 'Remove'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + label(l));
    rm.addEventListener('click', function () { cart = cart.filter(function (x) { return keyOf(x) !== keyOf(l); }); changed(); if (titleEl) titleEl.focus(); });
    li.appendChild(rm);
    li.setAttribute('data-item', keyOf(l));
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
      var all = cart.every(function (l) { return price(l.item, l.size) != null; });
      if (all) {
        sumEl.appendChild(document.createTextNode('Subtotal '));
        sumEl.appendChild(el('strong', '', money(cart.reduce(function (s, l) { return s + price(l.item, l.size) * l.quantity; }, 0))));
      } else {
        sumEl.textContent = 'Something in your cart has no price yet, so there is no subtotal to show.';
      }
    }
  }
  function changed() { save(); renderCount(); renderCart(); }
  function setQty(name, q, which) {
    var l = find(name); if (!l) return;
    l.quantity = Math.max(1, Math.min(isTrial(l) ? TRIAL_MAX : MAX, q));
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
  function add(name, size) {
    var line = size ? { item: name, size: size, quantity: 1 } : { item: name, quantity: 1 };
    var trial = isTrial(line), msg;
    if (trial && trials() >= TRIAL_MAX) {
      msg = 'The trial pack is one per customer, and one is already in your cart.';
    } else {
      var l = find(keyOf(line));
      if (l) l.quantity = Math.min(MAX, l.quantity + 1); else cart.push(line);
      changed();
      msg = label(line) + ' added to your cart.';
    }
    if (toast) {
      toast.textContent = msg;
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
    var box = !root.hidden ? root : (acct && !acct.hidden ? acct : null);
    if (!box) return;
    if (e.key === 'Escape') { if (box === root) close(); else acctClose(); return; }
    if (e.key !== 'Tab') return;
    // Keep the Tab key inside the open dialog.
    var f = Array.prototype.filter.call(box.querySelectorAll('button, input, select, textarea'), function (n) {
      return !n.disabled && n.offsetParent !== null;
    });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  document.querySelectorAll('[data-cart-add]').forEach(function (b) {
    b.addEventListener('click', function () {
      // The size picked on the tile (price-list.js). A pasta with no price yet
      // has no size to pick and goes in without one.
      var tileEl = b.closest('details') || b.parentNode;
      var pick = tileEl ? tileEl.querySelector('[data-cart-size]') : null;
      add(b.getAttribute('data-product') || 'Pasta', pick ? pick.value : '');
      // The pasta's card has done its job: close it, so it does not sit open
      // over the page after the pasta is in the cart (Haruun, 2026-12-07).
      var tile = b.closest('details');
      if (tile) { tile.open = false; var s = tile.querySelector('summary'); if (s) s.focus(); }
    });
  });
  checkoutBtn.addEventListener('click', function () { if (cart.length) { errEl.textContent = ''; show('checkout'); loadDays(); } });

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
    if (cart.length && !root.hidden) loadDays();
  }
  /* The days this cart can be for, from the server (lib/market/calendar.js):
     something made to order is ready the week after it is ordered. */
  var DAYS = [], daysAsked = 0;
  function option(value, text) { var o = el('option', '', text); o.value = value; return o; }
  function loadDays() {
    var ask = ++daysAsked, keep = dayIn.value;
    dayIn.disabled = timeIn.disabled = true;
    dayIn.textContent = ''; dayIn.appendChild(option('', 'Loading the days…'));
    api({ action: 'cart_days', shop: SHOP, items: cart, fulfillment: word() }).then(function (r) {
      if (ask !== daysAsked) return;
      if (!r || r.success !== true) throw new Error((r && r.error) || '');
      DAYS = r.days || [];
      dayIn.textContent = '';
      dayIn.appendChild(option('', DAYS.length ? 'Choose a day' : 'No day open right now'));
      DAYS.forEach(function (d) { dayIn.appendChild(option(d.iso, d.label)); });
      dayIn.disabled = !DAYS.length;
      dayIn.value = DAYS.some(function (d) { return d.iso === keep; }) ? keep : DAYS.length === 1 ? DAYS[0].iso : '';
      updateTimes();
    }).catch(function (e) {
      if (ask !== daysAsked) return;
      dayIn.textContent = ''; dayIn.appendChild(option('', 'The days could not be loaded'));
      whenNote.textContent = (e && e.message) || 'Please check your connection and try again, or call us at (825) 888-4218.';
    });
  }
  function updateTimes() {
    var d = null, keep = timeIn.value;
    DAYS.forEach(function (x) { if (x.iso === dayIn.value) d = x; });
    timeIn.textContent = '';
    timeIn.appendChild(option('', d ? 'Select a time' : 'Choose a day first…'));
    if (d) d.times.forEach(function (t) { timeIn.appendChild(option(t, t)); });
    timeIn.disabled = !d;
    if (d && d.times.indexOf(keep) > -1) timeIn.value = keep;
    whenNote.textContent = SHOP === 'market' && window.dacecotMarket && cart.some(function (l) { return window.dacecotMarket.items[l.item]; })
      ? 'Your cart has pasta we make to order, so it is ready the week after you order.' : '';
  }
  for (var i = 0; i < fulfil.length; i++) fulfil[i].addEventListener('change', applyFulfil);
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
      li.appendChild(el('span', 'cart__name', label(l) + ' × ' + l.quantity));
      li.appendChild(el('span', 'cart__line-total', l.line_cents == null ? '' : money(l.line_cents)));
      li.appendChild(el('span', 'cart__price', l.unit_cents == null ? 'Price not set yet' : money(l.unit_cents) + ' each'));
      list.appendChild(li);
    });
    function row(label, value, total) {
      var dt = el('dt', total ? 'is-total' : '', label), dd = el('dd', total ? 'is-total' : '', value);
      totals.appendChild(dt); totals.appendChild(dd);
    }
    row(SHOP === 'lunch' ? 'Lunch' : 'Pasta', r.subtotal || 'Prices not set yet');
    if (r.fulfillment === 'delivery') row('Delivery by Uber', r.fee || '');
    if (r.total) row('Total', r.total, true);
    else if (r.fulfillment === 'delivery' && r.fee) row('Total', 'Pasta + ' + r.fee, true);
    var text = (r.fulfillment === 'delivery' ? 'Delivery' : 'Pickup at the market') + ' on ' + prettyDay(r.day) + ' at ' + r.time + '.';
    if (r.fulfillment === 'delivery') {
      text += ' To ' + r.postal + '.';
      if (r.minutes) text += ' Uber estimates about ' + r.minutes + ' minutes once the courier is sent.';
    }
    when.textContent = text;
    payBtn.hidden = r.total_cents == null;
    payErr.textContent = r.total_cents == null ? 'Remove what has no price yet to pay for the rest.' : '';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    errEl.textContent = '';
    if (!cart.length) { errEl.textContent = 'Your cart is empty. Add a pasta first.'; return; }
    if (!form.checkValidity()) { form.reportValidity(); return; }
    var sub = cadence() !== 'once';
    if (sub && !account.signed_in) {
      errEl.textContent = 'A subscription needs an account. Sign in with your email, then come back to checkout.';
      close(); acctOpen();
      return;
    }
    var payload = { action: sub ? 'account_subscribe' : PREVIEW ? 'cart_preview' : 'cart_review', shop: SHOP, items: cart, fulfillment: word() };
    new FormData(form).forEach(function (v, k) { if (k !== 'fulfillment') payload[k] = v; });
    var label = reviewBtn.textContent;
    reviewBtn.disabled = true; reviewBtn.textContent = sub ? 'Starting your subscription…' : isDelivery() ? 'Asking Uber for the fee…' : 'Checking…';
    fetch('/api/send', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (r && r.success === true && sub) { setAccount(r); close(); acctOpen(); }
        else if (r && r.success === true) { reviewed = payload; renderReview(r); show('review'); }
        else errEl.textContent = (r && typeof r.error === 'string' && r.error) || 'We could not check that order. Please try again.';
      })
      .catch(function () { errEl.textContent = 'We could not check that order. Please try again.'; })
      .finally(function () { reviewBtn.disabled = false; reviewBtn.textContent = label; });
  });

  /* ---- pay: the server takes the stock, stores the order and answers with
     Square's page for exactly the total just shown ---- */
  payBtn.addEventListener('click', function () {
    if (!reviewed) return;
    var body = {}, label = payBtn.textContent;
    Object.keys(reviewed).forEach(function (k) { body[k] = reviewed[k]; });
    body.action = 'cart_checkout'; body.preview = PREVIEW;
    payErr.textContent = '';
    payBtn.disabled = true; payBtn.textContent = 'Opening Square…';
    api(body).then(function (r) {
      if (r && r.success === true && /^https:\/\//.test(r.pay_url || '')) { window.location.href = r.pay_url; return; }
      payErr.textContent = (r && typeof r.error === 'string' && r.error) || 'We could not open the checkout. Please try again.';
      payBtn.disabled = false; payBtn.textContent = label;
      document.dispatchEvent(new Event('dacecot:ordered'));
    }).catch(function () {
      payErr.textContent = 'We could not open the checkout. Please try again.';
      payBtn.disabled = false; payBtn.textContent = label;
    });
  });
  // Coming back with the browser's Back button must not find a dead button.
  window.addEventListener('pageshow', function (e) { if (e.persisted) { payBtn.disabled = false; payBtn.textContent = 'Pay with Square'; } });

  /* ---- one time, or a subscription ---- */
  var cadIn = form.querySelectorAll('[name="cadence"]'), subNote = $('[data-cart-sub-note]');
  function cadence() { for (var i = 0; i < cadIn.length; i++) if (cadIn[i].checked) return cadIn[i].value; return 'once'; }
  function applyCadence() {
    var sub = cadence() !== 'once';
    if (subNote) subNote.hidden = !sub;
    // A one-time order never needs an account; only a subscription does.
    var guestNote = $('[data-cart-guest-note]');
    if (guestNote) {
      guestNote.hidden = sub;
      guestNote.textContent = account.signed_in
        ? 'Signed in as ' + account.email + '. A one-time order does not need your account.'
        : 'Checking out as a guest: no account needed for a one-time order.';
    }
    reviewBtn.textContent = sub ? 'Start my subscription' : 'Review my order';
    $('[data-cart-day-label]').textContent = (sub ? 'First day of ' : 'Day of ') + word();
  }
  for (var c = 0; c < cadIn.length; c++) cadIn[c].addEventListener('change', applyCadence);
  for (var k = 0; k < fulfil.length; k++) fulfil[k].addEventListener('change', applyCadence);

  /* ---- the guest's account: sign in by email link, the subscription and the
     upcoming orders. Everything shown comes from the server's answer
     (lib/account/guest.js); nothing is charged in the preview. ---- */
  var acct = document.querySelector('[data-account]');
  var account = { signed_in: false };
  var acctOpener = null, signinToken = null;
  function A(sel) { return acct ? acct.querySelector(sel) : null; }
  function api(payload) {
    return fetch('/api/send', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); });
  }
  function acctShow(step) {
    acct.querySelectorAll('[data-acct-step]').forEach(function (s) { s.hidden = s.getAttribute('data-acct-step') !== step; });
    var t = A('[data-account-title]'); if (t) t.focus();
    var panel = A('.order-modal__panel'); if (panel) panel.scrollTop = 0;
  }
  function acctOpen() {
    if (!acct) return;
    acctOpener = document.activeElement;
    acct.hidden = false;
    document.body.classList.add('nav-open');
    acctShow(signinToken ? 'finish' : account.signed_in ? 'home' : 'signin');
  }
  function acctClose() {
    if (!acct) return;
    acct.hidden = true;
    document.body.classList.remove('nav-open');
    if (acctOpener && acctOpener.focus) acctOpener.focus();
  }
  function change(payload, errSel) {
    var err = A(errSel || '[data-acct-home-error]');
    if (err) err.textContent = '';
    return api(payload).then(function (r) {
      if (r && r.success === true) { setAccount(r); return true; }
      if (err) err.textContent = (r && typeof r.error === 'string' && r.error) || 'That did not work. Please try again.';
      return false;
    }).catch(function () { if (err) err.textContent = 'That did not work. Please try again.'; return false; });
  }
  function renderAccount() {
    var dot = document.querySelector('[data-account-dot]'), btn = document.querySelector('[data-account-open]');
    if (dot) dot.hidden = !account.signed_in;
    if (btn) btn.setAttribute('aria-label', account.signed_in ? 'Your account, signed in' : 'Your account, sign in');
    if (!acct || !account.signed_in) return;
    A('[data-acct-who]').textContent = 'Signed in as ' + account.email + '.';
    var s = account.subscription, live = s && s.status !== 'cancelled';
    A('[data-acct-none]').hidden = !!live;
    A('[data-acct-none]').textContent = s && s.status === 'cancelled'
      ? 'Your subscription is cancelled. To start a new one, add pasta to your cart and choose how often at checkout.'
      : 'You have no subscription yet. Add pasta to your cart, then choose how often at checkout.';
    A('[data-acct-sub]').hidden = !live;
    if (!live) return;
    var where = s.fulfillment === 'delivery' ? 'Delivery by Uber' + (s.address ? ' to ' + s.address.street + ', ' + s.address.postal : '') : 'Pickup at the market';
    A('[data-acct-summary]').textContent = (s.status === 'paused' ? 'Paused. ' : '') + s.cadence_label + ' at ' + s.time + '. ' + where + '. ' +
      (s.per_order ? s.per_order + ' each order' + (s.fulfillment === 'delivery' ? ', plus Uber\'s fee.' : '.') : 'Prices are not set yet, so there is no amount to show.');
    var lines = A('[data-acct-lines]'); lines.textContent = '';
    (s.lines || []).forEach(function (l) {
      var li = el('li', 'cart__line');
      li.appendChild(el('span', 'cart__name', label(l) + ' × ' + l.quantity));
      li.appendChild(el('span', 'cart__line-total', l.line_cents == null ? '' : money(l.line_cents)));
      lines.appendChild(li);
    });
    var up = A('[data-acct-upcoming]'); up.textContent = '';
    A('[data-acct-upcoming-h]').hidden = s.status === 'paused';
    (s.upcoming || []).forEach(function (u) {
      var li = el('li', u.status === 'scheduled' ? '' : 'is-off');
      li.appendChild(el('span', '', prettyDay(u.date) + ' at ' + u.time));
      li.appendChild(el('small', '', u.status === 'skipped' ? 'Skipped' : u.status === 'closed' ? 'We are closed that day, so there is no order.' : 'Scheduled'));
      if (u.status !== 'closed') {
        var b = el('button', '', u.status === 'skipped' ? 'Undo skip' : 'Skip'); b.type = 'button';
        b.setAttribute('aria-label', (u.status === 'skipped' ? 'Undo skip for ' : 'Skip ') + prettyDay(u.date));
        b.addEventListener('click', function () { b.disabled = true; change({ action: 'account_change', change: u.status === 'skipped' ? 'unskip' : 'skip', date: u.date }); });
        li.appendChild(b);
      }
      up.appendChild(li);
    });
    A('[data-acct-pause]').textContent = s.status === 'paused' ? 'Resume subscription' : 'Pause subscription';
  }
  function setAccount(r) {
    account = r && r.signed_in ? r : { signed_in: false };
    renderAccount();
    applyCadence();
    if (acct && !acct.hidden && !signinToken) acctShow(account.signed_in ? 'home' : 'signin');
  }
  if (acct) {
    var acctBtn = document.querySelector('[data-account-open]');
    if (acctBtn) acctBtn.addEventListener('click', acctOpen);
    acct.querySelectorAll('[data-account-close]').forEach(function (b) { b.addEventListener('click', acctClose); });
    var aForm = A('[data-acct-form]'), aSend = A('[data-acct-send]'), aErr = A('[data-acct-error]');
    aForm.addEventListener('submit', function (e) {
      e.preventDefault();
      aErr.textContent = '';
      var email = aForm.querySelector('[name="email"]').value.trim();
      if (!email) { aErr.textContent = 'Please enter your email.'; return; }
      aSend.disabled = true; aSend.textContent = 'Sending…';
      api({ action: 'account_link', email: email })
        .then(function (r) {
          if (r && r.success === true) {
            A('[data-acct-sent]').textContent = 'Check your email. We sent a sign-in link to ' + email + '. It works for 20 minutes.';
            acctShow('sent');
          } else aErr.textContent = (r && typeof r.error === 'string' && r.error) || 'We could not send the email. Please try again.';
        })
        .catch(function () { aErr.textContent = 'We could not send the email. Please try again.'; })
        .finally(function () { aSend.disabled = false; aSend.textContent = 'Email me a sign-in link'; });
    });
    A('[data-acct-again]').addEventListener('click', function () { acctShow('signin'); });
    A('[data-acct-finish]').addEventListener('click', function () {
      var b = A('[data-acct-finish]'), token = signinToken;
      b.disabled = true;
      change({ action: 'account_verify', token: token }, '[data-acct-finish-error]').then(function (ok) {
        b.disabled = false;
        if (!ok) return;
        signinToken = null;
        acctShow('home');
      });
    });
    A('[data-acct-pause]').addEventListener('click', function () {
      change({ action: 'account_change', change: account.subscription && account.subscription.status === 'paused' ? 'resume' : 'pause' });
    });
    A('[data-acct-cancel]').addEventListener('click', function () {
      if (window.confirm('Cancel your pasta subscription? No more orders will be scheduled.')) change({ action: 'account_change', change: 'cancel' });
    });
    A('[data-acct-signout]').addEventListener('click', function () {
      api({ action: 'account_signout' }).then(function () { setAccount(null); acctShow('signin'); }).catch(function () {});
    });

    // A sign-in link opens this page with the token after the #. Take it out
    // of the address bar at once, and wait for the guest to press the button.
    var m = /^#signin=([A-Za-z0-9_.\-]+)$/.exec(location.hash || '');
    if (m) {
      signinToken = m[1];
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      acctOpen();
    }
    api({ action: 'account_me' }).then(setAccount).catch(function () {});
  }

  // Back from Square after paying: the cart has done its job.
  if (/[?&]paid=1(&|$)/.test(location.search)) {
    cart = []; save();
    if (toast) { toast.textContent = PREVIEW ? 'Test payment done. No real card was charged.' : 'Grazie! Your confirmation is on its way by email.'; toast.hidden = false; }
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
  }

  renderCount();
  renderCart();
  applyFulfil();
  applyCadence();
})();
