/* Da Cecot Food — shared interactions */
(function () {
  'use strict';

  // Mark JS active so the reveal animation's initial hidden state applies
  // only when we can actually drive it. No JS = content stays visible.
  document.documentElement.classList.add('js');

  document.addEventListener('DOMContentLoaded', function () {
    /* ---- Mobile nav drawer (toggle, close button, backdrop, Esc) ---- */
    var toggle = document.querySelector('.nav-toggle');
    var links = document.querySelector('.nav-links');
    var backdrop = document.querySelector('.nav-backdrop');
    var closeBtn = document.querySelector('.nav-close');

    function setNav(open) {
      if (!links || !toggle) return;
      links.classList.toggle('open', open);
      toggle.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      document.body.classList.toggle('nav-open', open);
      if (backdrop) {
        backdrop.classList.toggle('show', open);
        if (open) backdrop.removeAttribute('hidden');
      }
    }

    if (toggle && links) {
      toggle.addEventListener('click', function () {
        setNav(!links.classList.contains('open'));
      });
      if (closeBtn) closeBtn.addEventListener('click', function () { setNav(false); });
      if (backdrop) backdrop.addEventListener('click', function () { setNav(false); });
      links.querySelectorAll('a').forEach(function (a) {
        a.addEventListener('click', function () { setNav(false); });
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && links.classList.contains('open')) setNav(false);
      });
    }

    /* ---- Dropdown (click on mobile, hover handled by CSS on desktop) ---- */
    document.querySelectorAll('.dropdown-toggle').forEach(function (btn) {
      var menu = btn.parentElement.querySelector('.dropdown-menu');
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var open = menu.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });

    /* ---- "Closed today" banner -------------------------------------
       The closure list (CMS "Days we are closed") ships on every page as
       #site-closures, and the banner itself is baked in by the build when
       the build ran on a closed day — so with JS off the notice is still
       there. This re-checks the list against the RESTAURANT's today, which
       is what makes the banner appear on the morning of a closure and clear
       itself the next morning, with no rebuild in between.

       Edmonton's date, not the visitor's: a guest reading this from Toronto
       at 12:30 AM is not looking at tomorrow's restaurant.

       And it does not only check on load. A phone left open on the menu page
       overnight would otherwise still say "closed today" over breakfast, so
       the check re-runs on a timer that lands ON midnight in Edmonton, and
       again whenever the tab is brought back to the front — the case a
       throttled background timer misses. */
    (function closureBanner() {
      var bar = document.getElementById('site-closure');
      var raw = document.getElementById('site-closures');
      if (!bar) return;

      var closed = [];
      var reasons = {};
      if (raw) {
        try {
          var cfg = JSON.parse(raw.textContent || '{}');
          if (Array.isArray(cfg.closed)) closed = cfg.closed;
          if (cfg.reasons && typeof cfg.reasons === 'object') reasons = cfg.reasons;
        } catch (e) { /* unreadable list: fall through to whatever was baked in */ }
      }

      // No usable date (ancient browser, no Intl) — leave the baked-in state
      // alone rather than guessing with the visitor's clock.
      if (!edmontonToday()) return;

      var announcement = document.getElementById('site-announcement');
      var shownFor = null;

      function apply() {
        var today = edmontonToday();
        if (!today) return;
        var shut = closed.indexOf(today) > -1;
        if (shut) {
          // Re-written per day, not just when empty: a page open across
          // midnight into a second closed day must name the new one.
          var text = bar.querySelector('.site-closure-text');
          if (text && shownFor !== today) text.textContent = closureText(today);
          bar.removeAttribute('hidden');
          // A "closed today" line above an "order delivery tonight" line reads
          // as two restaurants. The closure wins.
          if (announcement) announcement.setAttribute('hidden', '');
          shownFor = today;
        } else {
          bar.setAttribute('hidden', '');
          if (announcement) {
            // Past its last day (data-until), the announcement stays down.
            var until = announcement.getAttribute('data-until');
            if (until && today > until) announcement.setAttribute('hidden', '');
            else announcement.removeAttribute('hidden');
          }
          shownFor = null;
        }
      }

      apply();

      /* Re-check on a timer that converges on midnight: a minute apart while
         the day is young, then exactly the remaining seconds as midnight
         approaches, so the banner goes at 12:00 AM rather than up to a minute
         later. Each tick recomputes, so a laptop that slept through the
         rollover corrects itself on the next one. */
      (function tick() {
        var wait = Math.max(1000, Math.min(msToEdmontonMidnight() + 500, 60000));
        setTimeout(function () { apply(); tick(); }, wait);
      })();

      // A background tab's timers are throttled to the point of uselessness;
      // this is the check that actually fires when she reopens the phone.
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) apply();
      });

      function edmontonToday() {
        try {
          return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit'
          }).format(new Date());
        } catch (e) { return ''; }
      }

      /* Milliseconds until the next midnight IN EDMONTON. Read off the
         restaurant's own wall clock rather than computed from a UTC offset,
         so the twice-yearly DST shift needs no special case. */
      function msToEdmontonMidnight() {
        try {
          var parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'America/Edmonton', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
          }).format(new Date()).split(':');
          var h = +parts[0], mi = +parts[1], s = +parts[2];
          // 24:00:00 is how some engines render midnight itself.
          if (h === 24) h = 0;
          var elapsed = ((h * 60 + mi) * 60 + s) * 1000;
          return Math.max(0, 86400000 - elapsed);
        } catch (e) { return 60000; }
      }

      // Same sentence the generator writes, for the day it did not build for.
      function closureText(iso) {
        var WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        var MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        var q = String(iso).split('-');
        var d = new Date(Date.UTC(+q[0], +q[1] - 1, +q[2]));
        var label = WD[d.getUTCDay()] + ', ' + MO[d.getUTCMonth()] + ' ' + d.getUTCDate();
        // "for deep cleaning", when that day's line gave a reason.
        var why = reasons[iso] ? ' for ' + reasons[iso] : '';
        return 'We\u2019re closed today (' + label + ')' + why + '. Online reservations and pasta-shop pickups are paused for the day \u2014 back at our regular hours.';
      }
    })();

    /* ---- FAQ accordion ---- */
    document.querySelectorAll('.faq-q').forEach(function (q) {
      q.addEventListener('click', function () {
        var item = q.closest('.faq-item');
        var isOpen = item.classList.contains('open');
        item.classList.toggle('open', !isOpen);
        q.setAttribute('aria-expanded', !isOpen ? 'true' : 'false');
      });
    });

    /* ---- Header shadow + back-to-top on scroll ---- */
    var header = document.querySelector('.header');
    var toTop = document.querySelector('.back-to-top');
    var footerEl = document.querySelector('.footer');
    var footerVisible = false;
    // Hide the back-to-top button once the footer is in view so it never
    // overlaps the footer text.
    if (footerEl && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        footerVisible = entries[0].isIntersecting;
        onScroll();
      }, { rootMargin: '0px 0px -40px 0px' }).observe(footerEl);
    }
    function onScroll() {
      var y = window.scrollY || window.pageYOffset;
      if (header) header.classList.toggle('scrolled', y > 10);
      if (toTop) toTop.classList.toggle('show', y > 420 && !footerVisible);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (toTop) {
      toTop.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    /* ---- Fade-up reveal on scroll ---- */
    var revealEls = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window && revealEls.length) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      revealEls.forEach(function (el) { io.observe(el); });

      // Failsafe: if the observer never delivers (e.g. tab loaded hidden),
      // reveal everything after a short delay so content is never stuck.
      setTimeout(function () {
        revealEls.forEach(function (el) { el.classList.add('visible'); });
      }, 2500);
    } else {
      revealEls.forEach(function (el) { el.classList.add('visible'); });
    }

    /* ---- Form submission via Formsubmit AJAX ---- */
    document.querySelectorAll('form[data-formsubmit]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!form.checkValidity()) { form.reportValidity(); return; }

        var btn = form.querySelector('button[type="submit"]');
        var successEl = form.querySelector('.form-success');
        var errorEl = form.querySelector('.form-error');
        var label = btn ? btn.textContent : '';

        /* The server says WHY it refused ("Only 4 seats left for that class",
           "That class is fully booked", "closed that day") and the guest needs
           to read it — the generic "Something went wrong, email us" line sent
           a guest with a fixable booking off to write an email instead of
           dropping one seat. The built-in text stays as the fallback for a
           network failure or a reply with no reason in it, and is restored on
           the next attempt so a stale reason never outlives the request. */
        if (errorEl && errorEl.dataset.generic == null) errorEl.dataset.generic = errorEl.textContent;
        function showError(reason) {
          if (!errorEl) return;
          var why = typeof reason === 'string' ? reason.trim() : '';
          errorEl.textContent = why
            ? why + ' If you need a hand, call us at (825) 888-4218 or email info@dacecotfood.com.'
            : errorEl.dataset.generic;
          errorEl.classList.add('show');
        }
        if (errorEl) errorEl.classList.remove('show');

        if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }

        // Optional Square checkout: open a tab now (within the click gesture) so
        // it isn't popup-blocked; we point it at the pay URL once the email sends.
        var payUrl = form.dataset.payUrl || '';
        // A delivery order's checkout is made by the server for the exact total
        // (pasta + Uber's fee), so its URL arrives in the reply instead.
        var serverPay = form.dataset.serverPay === '1';
        var payWin = (payUrl || serverPay) ? window.open('', '_blank') : null;

        var payload = { _subject: form.dataset.subject || 'New message — da Cecot Food' };
        new FormData(form).forEach(function (v, k) { payload[k] = v; });
        // Pass the Square checkout link so the confirmation email can include a
        // "complete your payment" button (a fallback if they don't pay right away).
        if (form.dataset.payUrl && !serverPay) payload.pay_link = form.dataset.payUrl;
        // Pass the unit price (order modal) so the order record knows the amount.
        if (form.dataset.price) payload.price = form.dataset.price;

        fetch('/api/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload)
        })
          .then(function (r) { return r.json(); })
          .then(function (r) {
            if (r.success === 'true' || r.success === true) {
              if (successEl) successEl.classList.add('show');
              document.dispatchEvent(new Event('dacecot:ordered'));
              form.querySelectorAll('input:not([type=hidden]):not([type=radio]), textarea, select').forEach(function (f) { f.value = ''; });
              var go = serverPay ? (typeof r.pay_url === 'string' && /^https:\/\//.test(r.pay_url) ? r.pay_url : '') : payUrl;
              if (go) {
                if (payWin && !payWin.closed) { payWin.location = go; }
                else { window.location.href = go; }
              } else if (payWin) { payWin.close(); }
            } else {
              showError(r && r.error);
              if (payWin) payWin.close();
            }
          })
          .catch(function () { showError(''); if (payWin) payWin.close(); })
          .finally(function () { if (btn) { btn.disabled = false; btn.textContent = label; } });
      });
    });

    /* ---- Per-product order modal (Pasta Shop) ---- */
    var orderModal = document.querySelector('[data-order-modal]');
    if (orderModal) {
      var omForm = orderModal.querySelector('form');
      var omTitle = orderModal.querySelector('[data-order-title]');
      var omPrice = orderModal.querySelector('[data-order-price]');
      var omProduct = orderModal.querySelector('[data-order-product]');
      var omNote = orderModal.querySelector('[data-order-note]');
      var omSubmit = orderModal.querySelector('[data-order-submit]');

      /* Pickup-time picker — offers only times inside our opening hours for the
         chosen day (from the #pickup-hours JSON). Closed days (Wed, first Sunday
         of the month) are blocked with a clear message. */
      var omDay = orderModal.querySelector('[name="pickup_day"]');
      var omTime = orderModal.querySelector('[name="pickup_time"]');
      var omPickNote = orderModal.querySelector('[data-pickup-note]');
      var PICK_HOURS = {}, pickFirstSunClosed = false, pickClosed = [];
      try {
        var phRaw = document.getElementById('pickup-hours');
        var phCfg = phRaw ? JSON.parse(phRaw.textContent) : {};
        PICK_HOURS = phCfg.hours || {}; pickFirstSunClosed = !!phCfg.firstSundayClosed;
        if (Array.isArray(phCfg.closed)) pickClosed = phCfg.closed;
      } catch (e) {}
      /* Pickup or delivery (only on a page built with delivery switched on).
         Delivery uses the same day and time pickers, sent under their own
         names, plus an address; the fee is Uber's quote for that address,
         asked from the server. The server re-checks everything on submit. */
      var omFulfil = orderModal.querySelectorAll('[name="fulfillment"]');
      var omDelivery = orderModal.querySelector('[data-delivery-fields]');
      var omQuote = orderModal.querySelector('[data-delivery-quote]');
      var omQuoteHint = omQuote ? omQuote.textContent : '';
      function isDelivery() {
        for (var i = 0; i < omFulfil.length; i++) if (omFulfil[i].checked && omFulfil[i].value === 'delivery') return true;
        return false;
      }
      function pw(cap) { var w = isDelivery() ? 'delivery' : 'pickup'; return cap ? w.charAt(0).toUpperCase() + w.slice(1) : w; }
      function setText(sel, text) { var el = orderModal.querySelector(sel); if (el) el.textContent = text; }
      function applyFulfil() {
        if (!omDelivery) return;
        var del = isDelivery();
        omDelivery.hidden = !del;
        ['delivery_address', 'delivery_postal'].forEach(function (n) {
          var f = omDelivery.querySelector('[name="' + n + '"]'); if (f) f.required = del;
        });
        if (omDay) omDay.name = del ? 'delivery_day' : 'pickup_day';
        if (omTime) omTime.name = del ? 'delivery_time' : 'pickup_time';
        setText('[data-day-label]', del ? 'Day of delivery' : 'Day of pickup');
        setText('[data-time-label]', del ? 'Delivery time' : 'Pickup time');
        setText('[data-order-kicker]', del ? 'Order for delivery' : 'Order for pickup');
        setText('[data-order-success]', del
          ? 'Grazie! Your order is in. Our secure Square checkout has opened so you can pay for your pasta and delivery.'
          : 'Grazie! We\'ve got your order. We\'ll confirm your pickup by phone or email shortly.');
        if (del) {
          omForm.dataset.serverPay = '1';
          if (omNote) omNote.style.display = '';
          if (omSubmit) omSubmit.textContent = 'Proceed to Payment';
        } else {
          delete omForm.dataset.serverPay;
          var hasPay = !!omForm.dataset.payUrl;
          if (omNote) omNote.style.display = hasPay ? '' : 'none';
          if (omSubmit) omSubmit.textContent = hasPay ? 'Proceed to Payment' : 'Send My Order';
        }
        updatePickup();
      }
      for (var fi = 0; fi < omFulfil.length; fi++) omFulfil[fi].addEventListener('change', applyFulfil);
      var omCheck = orderModal.querySelector('[data-delivery-check]');
      if (omCheck && omQuote) {
        omCheck.addEventListener('click', function () {
          var a = omDelivery.querySelector('[name="delivery_address"]'), p = omDelivery.querySelector('[name="delivery_postal"]');
          if (!a.value.trim() || !p.value.trim()) { omQuote.textContent = 'Enter your street address and postal code first.'; return; }
          omCheck.disabled = true; omQuote.textContent = 'Asking Uber for the fee…';
          fetch('/api/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ action: 'delivery_quote', delivery_address: a.value, delivery_postal: p.value })
          })
            .then(function (r) { return r.json(); })
            .then(function (r) {
              if (r && r.success === true && typeof r.fee === 'string') {
                omQuote.textContent = 'Delivery to ' + r.postal + ': ' + r.fee +
                  (r.minutes ? '. Uber estimates about ' + r.minutes + ' minutes once the courier is sent' : '') +
                  '. The fee is confirmed at checkout.';
              } else {
                omQuote.textContent = (r && typeof r.error === 'string' && r.error) || 'We could not get a delivery price just now. Please try again, or choose pickup.';
              }
            })
            .catch(function () { omQuote.textContent = 'We could not get a delivery price just now. Please try again, or choose pickup.'; })
            .finally(function () { omCheck.disabled = false; });
        });
      }

      var PICK_STEP = 30;
      function pickFmt(m) {
        var h = Math.floor(m / 60), mm = m % 60, ap = h < 12 ? 'AM' : 'PM', hh = h % 12;
        if (hh === 0) hh = 12;
        return hh + ':' + String(mm).padStart(2, '0') + ' ' + ap;
      }
      function updatePickup() {
        if (!omTime) return;
        var v = omDay ? omDay.value : '';
        if (!v) {
          omTime.innerHTML = '<option value="">Choose a ' + pw() + ' day first…</option>';
          omTime.disabled = true;
          if (omPickNote) omPickNote.textContent = pw(true) + ' times follow our opening hours.';
          return;
        }
        // A one-off closure beats the weekly hours: the doors are shut that day,
        // so there is nothing to pick up whatever the opening hours say.
        if (pickClosed.indexOf(v) > -1) {
          omTime.innerHTML = '<option value="">Closed — choose another day</option>';
          omTime.disabled = true;
          if (omPickNote) omPickNote.textContent = "We're closed that day — please choose another for " + pw() + '.';
          return;
        }
        var p = v.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]), dow = d.getDay();
        var firstSun = pickFirstSunClosed && dow === 0 && d.getDate() <= 7;
        var wins = PICK_HOURS[dow] || [];
        if (!wins.length || firstSun) {
          omTime.innerHTML = '<option value="">Closed — choose another day</option>';
          omTime.disabled = true;
          if (omPickNote) omPickNote.textContent = firstSun
            ? "We're closed the first Sunday of every month — please choose another day."
            : 'No pasta ' + pw() + ' that day. Please choose Thursday to Sunday.';
          return;
        }
        var opts = '<option value="">Select a time</option>';
        wins.forEach(function (w) {
          for (var t = w[0]; t <= w[1]; t += PICK_STEP) opts += '<option value="' + pickFmt(t) + '">' + pickFmt(t) + '</option>';
        });
        omTime.innerHTML = opts;
        omTime.disabled = false;
        if (omPickNote) omPickNote.textContent = pw(true) + ' during our opening hours on your chosen day.';
      }
      var pickTodayISO = '';
      if (omDay) {
        var pickToday = new Date();
        pickTodayISO = omDay.min = pickToday.getFullYear() + '-' + String(pickToday.getMonth() + 1).padStart(2, '0') + '-' + String(pickToday.getDate()).padStart(2, '0');
        omDay.addEventListener('change', updatePickup);
      }

      /* Sizes and prices (lib/delivery/price-list.js, Erika 2026-12-07). The
         price shown here is for the guest; the server works the order total
         out from the same list and ignores any price the browser sends. */
      var PASTA_PRICES = {};
      try { var ppRaw = document.getElementById('pasta-prices'); PASTA_PRICES = ppRaw ? JSON.parse(ppRaw.textContent) || {} : {}; } catch (e) { PASTA_PRICES = {}; }
      var omSizeField = orderModal.querySelector('[data-order-size-field]');
      var omSize = orderModal.querySelector('[data-order-size]');
      var omOffer = orderModal.querySelector('[data-order-offer]');
      var omQty = orderModal.querySelector('[name="quantity"]');
      var omCurrent = '';
      var money = function (c) { return '$' + (c / 100).toFixed(2); };
      var sizeOpts = function () { var o = PASTA_PRICES[omCurrent]; return Array.isArray(o) ? o : []; };
      var applySize = function () {
        var opts = sizeOpts(), pick = null;
        for (var i = 0; i < opts.length; i++) if (omSize && opts[i].size === omSize.value) pick = opts[i];
        if (omPrice) omPrice.textContent = pick && pick.cents != null ? money(pick.cents) + ' each' : pick ? 'We confirm the price with you' : '';
        omForm.dataset.subject = 'Pasta Shop Order: ' + omCurrent + (pick ? ', ' + pick.size : '');
        if (pick && pick.cents != null) omForm.dataset.price = money(pick.cents); else delete omForm.dataset.price;
        if (omQty) {
          // The trial pack is one per customer.
          omQty.max = pick && pick.trial ? '1' : '';
          if (pick && pick.trial) omQty.value = '1';
        }
      };
      if (omSize) omSize.addEventListener('change', applySize);

      var openOrder = function (btn) {
        var product = btn.getAttribute('data-product') || 'Order';
        var pay = btn.getAttribute('data-pay') || '';
        omCurrent = product;
        if (omTitle) omTitle.textContent = product;
        if (omProduct) omProduct.value = product;
        var opts = sizeOpts();
        if (omSize) {
          omSize.innerHTML = opts.map(function (o) { return '<option value="' + o.size + '">' + o.size + (o.cents == null ? '' : ' · ' + money(o.cents)) + '</option>'; }).join('');
          omSize.required = opts.length > 0;
          omSize.disabled = !opts.length;
        }
        if (omSizeField) omSizeField.hidden = !opts.length;
        if (omOffer) omOffer.hidden = !opts.some(function (o) { return o.trial; });
        applySize();
        if (pay) { omForm.dataset.payUrl = pay; if (omNote) omNote.style.display = ''; if (omSubmit) omSubmit.textContent = 'Proceed to Payment'; }
        else { delete omForm.dataset.payUrl; if (omNote) omNote.style.display = 'none'; if (omSubmit) omSubmit.textContent = 'Send My Order'; }
        omForm.querySelectorAll('.form-success, .form-error').forEach(function (e) { e.classList.remove('show'); });
        if (omQuote) omQuote.textContent = omQuoteHint;
        /* Made to order: only next week's market days (the server's list,
           js/market.js). Without the list the server still checks the day. */
        var mk = window.dacecotMarket, made = mk && mk.items && mk.items[product] && mk.pickup && mk.pickup.length;
        if (omDay) {
          omDay.min = made ? mk.pickup[0] : pickTodayISO;
          omDay.max = made ? mk.pickup[mk.pickup.length - 1] : '';
          if (omDay.value && (omDay.value < omDay.min || (omDay.max && omDay.value > omDay.max))) omDay.value = '';
        }
        applyFulfil();
        updatePickup();
        if (made && omPickNote && !omDay.value) omPickNote.textContent = 'Made to order: pickup is next week, Thursday to Sunday.';
        orderModal.hidden = false;
        document.body.classList.add('nav-open');
      };
      var closeOrder = function () { orderModal.hidden = true; document.body.classList.remove('nav-open'); };
      document.querySelectorAll('[data-order-open]').forEach(function (b) {
        b.addEventListener('click', function () { openOrder(b); });
      });
      orderModal.querySelectorAll('[data-order-close]').forEach(function (c) { c.addEventListener('click', closeOrder); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !orderModal.hidden) closeOrder(); });
    }

    /* ---- Class / drop-in date pills: drop the ones already in the past ----
       The pills are baked in at BUILD time, and the site only rebuilds on a
       push — so a page built on a Tuesday still offers that week's Sunday a
       week later, reading "12 of 12 seats left". The server then refuses it
       ("no longer available") and the guest is left with an error for a date
       the page itself put in front of them. Judged against Edmonton's date,
       like every other date on the site; a pill for today stays, since the
       server treats today as bookable too. Runs BEFORE the availability
       ticker below so a removed pill never gets a seat count. If the pill that
       carried `required` goes, the next live one takes it, so "pick a date" is
       still enforced. */
    (function () {
      var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var today;
      try {
        today = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date());
      } catch (e) { return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return;
      // 'Sunday, October 11, 2026' -> '2026-10-11'; anything else -> '' (left alone).
      function isoOf(label) {
        var m = /^\w+, (\w+) (\d{1,2}), (\d{4})$/.exec(String(label || '').trim());
        if (!m) return '';
        var mi = MONTHS.indexOf(m[1]);
        if (mi < 0) return '';
        return m[3] + '-' + String(mi + 1).replace(/^(\d)$/, '0$1') + '-' + String(m[2]).replace(/^(\d)$/, '0$1');
      }
      ['class_date', 'class_date_2', 'drop_in_date'].forEach(function (name) {
        var pills = [].slice.call(document.querySelectorAll('.date-pill input[name="' + name + '"]'));
        var lostRequired = false;
        pills.forEach(function (input) {
          var iso = isoOf(input.value);
          if (!iso || iso >= today) return;
          if (input.required) lostRequired = true;
          var label = input.closest('.date-pill');
          if (label && label.parentNode) label.parentNode.removeChild(label);
          else input.disabled = true;
        });
        if (lostRequired) {
          var next = document.querySelector('.date-pill input[name="' + name + '"]:not([disabled])');
          if (next) next.required = true;
        }
      });
      // Text that ends on a date (e.g. "a protein is included through Dec 31"):
      // gone from Edmonton's next day, even on a page built before it.
      [].slice.call(document.querySelectorAll('[data-show-until]')).forEach(function (el) {
        var until = el.getAttribute('data-show-until');
        if (/^\d{4}-\d{2}-\d{2}$/.test(until) && today > until && el.parentNode) el.parentNode.removeChild(el);
      });
      // ...and text that starts on a date (the Monthly Specialty Menu card's
      // next window): shown from Edmonton's that day, hidden before it.
      [].slice.call(document.querySelectorAll('[data-show-from]')).forEach(function (el) {
        var from = el.getAttribute('data-show-from');
        if (/^\d{4}-\d{2}-\d{2}$/.test(from)) el.hidden = today < from;
      });
      // Drop-in runs only on dates Erika lists; once every listed date has
      // passed, swap the form for the "new dates coming soon" line.
      // Same for the Sunday class: no pill left (past, closed or held back).
      var classBooking = document.querySelector('[data-class-booking]');
      if (classBooking && !document.querySelector('.date-pill input[name="class_date"]')) {
        classBooking.hidden = true;
        var classNone = document.querySelector('[data-class-none]');
        if (classNone) classNone.hidden = false;
      }
      var dropBooking = document.querySelector('[data-dropin-booking]');
      if (dropBooking && !document.querySelector('.date-pill input[name="drop_in_date"]')) {
        dropBooking.hidden = true;
        var none = document.querySelector('[data-dropin-none]');
        if (none) none.hidden = false;
      }
    })();

    /* ---- Sunday class: live availability ticker + 1st/2nd choice ---- */
    (function () {
      var firstPills = [].slice.call(document.querySelectorAll('input[name="class_date"]'));
      if (!firstPills.length) return;
      var secondPills = [].slice.call(document.querySelectorAll('input[name="class_date_2"]'));
      var guestsSel = document.getElementById('spc-guests');
      var clearBtn = document.querySelector('[data-clear-second]');

      // The 2nd choice is a backup, so it must be a DIFFERENT Sunday. Whichever
      // date is picked as 1st gets disabled in the 2nd group (and cleared if it
      // was already selected there).
      function syncSecondChoice() {
        var chosen = document.querySelector('input[name="class_date"]:checked');
        var chosenVal = chosen ? chosen.value : null;
        secondPills.forEach(function (p) {
          var label = p.closest('.date-pill');
          var isSame = chosenVal != null && p.value === chosenVal;
          if (isSame && p.checked) p.checked = false;
          // Never re-enable a pill that is disabled because the class is full.
          if (p.dataset.soldOut === '1') return;
          p.disabled = isSame;
          if (label) {
            label.style.opacity = isSame ? '0.3' : '';
            label.style.pointerEvents = isSame ? 'none' : '';
          }
        });
        if (clearBtn) {
          clearBtn.hidden = !document.querySelector('input[name="class_date_2"]:checked');
        }
      }

      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          secondPills.forEach(function (p) { p.checked = false; });
          syncSecondChoice();
        });
      }
      firstPills.forEach(function (p) { p.addEventListener('change', syncSecondChoice); });
      secondPills.forEach(function (p) { p.addEventListener('change', syncSecondChoice); });
      syncSecondChoice();

      fetch('/api/class-availability', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (a) {
          if (!a || !a.max) return;
          var avail = {};
          // Both groups show the same live seat counts — a guest should not pick
          // a backup that is already full.
          firstPills.concat(secondPills).forEach(function (input) {
            var info = (a.dates && a.dates[input.value]) || { booked: 0, left: a.max };
            // Built sold out (Erika marked the Sunday full in the CMS). The pill
            // already carries its own "Fully booked" tag and is disabled —
            // re-labelling it here would stack a second tag on top, and reading
            // the live count would quietly re-open a date she closed.
            if (input.dataset.soldOut === '1') { avail[input.value] = 0; return; }
            // Past its booking cutoff — built greyed with its own "Booking
            // closed" tag. Leave it; the live count must not re-open it.
            if (input.dataset.closed === '1') { avail[input.value] = 0; return; }
            avail[input.value] = info.left;
            var label = input.closest('.date-pill');
            var span = label && label.querySelector('span');
            if (!span) return;
            var tag = document.createElement('em');
            tag.style.cssText = 'display:block;font-style:normal;font-size:0.72em;opacity:0.8;margin-top:2px;';
            if (info.left <= 0) {
              tag.textContent = 'Fully booked';
              input.disabled = true;
              input.dataset.soldOut = '1';
              label.style.opacity = '0.45';
              label.style.pointerEvents = 'none';
            } else if (info.left <= 4) {
              tag.textContent = 'Only ' + info.left + ' seat' + (info.left === 1 ? '' : 's') + ' left';
              tag.style.color = '#ad5217';
              tag.style.opacity = '1';
              tag.style.fontWeight = '600';
            } else {
              tag.textContent = info.left + ' of ' + a.max + ' seats left';
            }
            span.appendChild(tag);
          });
          // Cap the guest count to what's left for the chosen 1st-choice date.
          function capGuests() {
            if (!guestsSel) return;
            var chosen = document.querySelector('input[name="class_date"]:checked');
            var left = chosen ? avail[chosen.value] : null;
            [].forEach.call(guestsSel.options, function (opt, i) {
              opt.disabled = left != null && (i + 1) > left;
            });
            if (left != null && guestsSel.selectedIndex + 1 > left) guestsSel.selectedIndex = Math.max(0, left - 1);
          }
          firstPills.forEach(function (p) { p.addEventListener('change', capGuests); });
          capGuests();
          syncSecondChoice();
        })
        .catch(function () { /* ticker is progressive enhancement — booking still works */ });
    })();

    /* ---- Site analytics: one beacon per page view (lib/analytics.js) ----
       No cookies and nothing stored in the browser. sendBeacon survives the
       page closing and never delays it. The cancel page is skipped — its
       address carries a booking id and signature. */
    function siteBeacon(payload) {
      try {
        var body = JSON.stringify(Object.assign({ action: 'track' }, payload));
        if (navigator.sendBeacon) navigator.sendBeacon('/api/send', new Blob([body], { type: 'application/json' }));
        else fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
      } catch (e) { /* analytics must never break the page */ }
    }
    if (!document.querySelector('[data-guest-cancel]')) {
      siteBeacon({ kind: 'view', path: window.location.pathname, ref: document.referrer || '' });
    }

    /* ---- Gift cards: exact-amount dialog + analytics ----
       Square's preset buttons can't show $45 or $95, so a fixed-value card
       says the exact amount BEFORE the guest leaves for Square. Events carry
       the card slug and displayed value only — never anything about the
       buyer or recipient. */
    (function () {
      var grid = document.querySelector('.gift-grid');
      if (!grid) return;
      // Cards seen this visit go in one beacon when the page is left; a click
      // to Square goes immediately (the guest is about to leave).
      var seen = [];
      function track(name, el) {
        var slug = el.getAttribute('data-gift-slug') || el.getAttribute('data-gift-card');
        if (name === 'card_view') { if (seen.indexOf(slug) < 0) seen.push(slug); }
        else siteBeacon({ kind: 'gift', click: slug });
        try { window.va && window.va('event', { name: name, data: { slug: slug, value: el.getAttribute('data-gift-value') } }); } catch (e) {}
      }
      function flushSeen() {
        if (!seen.length) return;
        siteBeacon({ kind: 'gift', views: seen });
        seen = [];
      }
      window.addEventListener('pagehide', flushSeen);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushSeen(); });

      if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            track('card_view', en.target);
            io.unobserve(en.target);   // once per card per visit
          });
        }, { threshold: 0.5 });
        Array.prototype.forEach.call(document.querySelectorAll('[data-gift-card]'), function (c) { io.observe(c); });
      }

      Array.prototype.forEach.call(document.querySelectorAll('[data-gift-go]'), function (a) {
        a.addEventListener('click', function () { track('gift_card_click', a); });
      });

      var dlg = document.querySelector('[data-gift-dialog]');
      var go = dlg && dlg.querySelector('[data-gift-continue]');
      var current = null;
      Array.prototype.forEach.call(document.querySelectorAll('[data-gift-open]'), function (b) {
        b.addEventListener('click', function () {
          current = b;
          dlg.querySelector('[data-gift-dialog-title]').textContent = b.getAttribute('data-gift-title');
          dlg.querySelector('[data-gift-dialog-amount]').textContent = b.getAttribute('data-gift-exact');
          if (typeof dlg.showModal === 'function') dlg.showModal();
          else { track('gift_card_click', b); window.open(go.href, '_blank', 'noopener'); }
        });
      });
      if (dlg) {
        go.addEventListener('click', function () { if (current) track('gift_card_click', current); dlg.close(); });
        dlg.querySelector('[data-gift-close]').addEventListener('click', function () { dlg.close(); });
        dlg.addEventListener('close', function () { if (current) current.focus(); });
      }
    })();

    /* ---- Visit Us message form, opened from a "family class" link ----
       (Haruun, 2026-12-01: families go to the inquiry form, not an email
       address.) ?inquiry=family-class picks "Pasta Classes", which routes to
       inquiries@, and starts the message so Erika sees what is asked. */
    (function () {
      var form = document.querySelector('[data-inquiry-form]');
      if (!form) return;
      var PRESETS = {
        'family-class': { type: 'Pasta Classes', message: 'Family Sunday lunch pasta class\nAdults: \nKids and their ages: \nSundays that suit us: ' }
      };
      var pre = PRESETS[new URLSearchParams(window.location.search).get('inquiry') || ''];
      if (!pre) return;
      var type = form.querySelector('[name="inquiry_type"]');
      var msg = form.querySelector('[name="message"]');
      if (type) type.value = pre.type;
      if (msg && !msg.value) msg.value = pre.message;
    })();

    /* ---- Cancel a reservation (link from the confirmation email) ----
       Loading the page only LOOKS the booking up. Mail scanners open every
       link in an email, so the cancel itself waits for the guest's click. */
    (function () {
      var box = document.querySelector('[data-guest-cancel]');
      if (!box) return;
      var q = new URLSearchParams(window.location.search);
      var ref = { r: q.get('r') || '', t: q.get('t') || '' };
      var title = box.querySelector('[data-gc-title]');
      var msg = box.querySelector('[data-gc-msg]');
      var details = box.querySelector('[data-gc-details]');
      var actions = box.querySelector('[data-gc-actions]');
      var btn = box.querySelector('[data-gc-confirm]');

      function post(action) {
        return fetch('/api/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ action: action, r: ref.r, t: ref.t })
        }).then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
      }
      function showBooking(b) {
        if (!b) return;
        details.innerHTML = '';
        [['Date', b.date], ['Time', b.time], ['Party size', b.partySize]].forEach(function (pair) {
          if (!pair[1]) return;
          var p = document.createElement('p');
          p.style.margin = '4px 0';
          var s = document.createElement('strong');
          s.textContent = pair[0] + ': ';
          p.appendChild(s);
          p.appendChild(document.createTextNode(pair[1]));
          details.appendChild(p);
        });
        details.hidden = false;
      }
      function done(b, already, emailed) {
        showBooking(b);
        title.textContent = 'Your reservation is cancelled';
        msg.textContent = already
          ? 'This reservation was already cancelled — there is nothing else you need to do.'
          : 'Done — we have let the restaurant know' + (emailed ? ', and a confirmation is on its way to your inbox' : '') + '. We hope to see you another time!';
        actions.hidden = true;
      }

      if (!ref.r || !ref.t) { msg.textContent = 'This cancellation link isn’t complete. Please use the button in your confirmation email, or call us.'; return; }

      post('cancel_lookup').then(function (j) {
        if (!j.ok) { msg.textContent = j.error || 'We couldn’t find that reservation. Please call us.'; return; }
        showBooking(j.booking);
        if (j.reason === 'cancelled') return done(j.booking, true);
        if (!j.canCancel) {
          msg.textContent = j.reason === 'too_late'
            ? 'Your reservation is less than ' + j.cutoffHours + ' hours away, so it can’t be cancelled online. Please give us a call — thank you!'
            : 'This reservation can’t be cancelled online. Please give us a call.';
          return;
        }
        msg.textContent = (j.booking.firstName ? 'Ciao ' + j.booking.firstName + ' — ' : '') + 'do you want to cancel this reservation?';
        actions.hidden = false;
      }).catch(function () { msg.textContent = 'We couldn’t load your reservation. Please try again in a minute, or call us.'; });

      btn.addEventListener('click', function () {
        btn.disabled = true;
        btn.textContent = 'Cancelling…';
        post('cancel_confirm').then(function (j) {
          if (j.ok && j.cancelled) return done(j.booking, j.already, j.guestEmailed);
          msg.textContent = j.error || 'We couldn’t cancel that online. Please call us.';
          actions.hidden = true;
        }).catch(function () {
          btn.disabled = false;
          btn.textContent = 'Yes, cancel my reservation';
          msg.textContent = 'That didn’t go through — please try again, or call us.';
        });
      });
    })();

    /* ---- Reservations paused (set from the site manager, mid-service) ----
       The page is static and was built long before Erika pressed pause, so the
       state has to come from the server at load. If this fetch fails we leave
       the form exactly as it is: api/send.js is the one that actually refuses a
       booking, and showing a guest a "paused" screen because their wifi
       hiccuped would cost a table for no reason. */
    (function () {
      var pausedBox = document.querySelector('[data-res-paused]');
      var formBox = document.querySelector('[data-res-form]');
      if (!pausedBox || !formBox) return;

      fetch('/api/status', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (s) {
          var p = s && s.reservations;
          if (!p || !p.paused) return;
          var when = pausedBox.querySelector('[data-res-paused-until]');
          if (when && p.forToday) {
            // "For a moment" reads wrong for a whole evening — say what it is.
            when.parentNode.textContent = 'We are not taking new online table requests for the rest of today. Online booking opens again tomorrow.';
          } else if (when && p.untilLabel) when.textContent = ' — we will be back online around ' + p.untilLabel;
          formBox.hidden = true;
          pausedBox.hidden = false;
        })
        .catch(function () { /* leave the form up; the server still decides */ });
    })();

    /* ---- Reservation hours-aware time picker ---- */
    (function () {
      var dateInput = document.getElementById('res-date');
      var timeSel = document.querySelector('[data-res-time]');
      var msg = document.querySelector('[data-res-msg]');
      if (!dateInput || !timeSel) return;
      // Service windows by weekday (0=Sun … 6=Sat): [openMinutes, closeMinutes].
      // Sourced from the CMS hours via the embedded #service-hours JSON; the
      // hardcoded fallback only applies if that block is ever missing.
      var WIN = {
        0: [[720, 960]],              // Sun 12:00–4:00
        1: [[990, 1200]],             // Mon 4:30–8
        2: [[720, 900], [990, 1200]], // Tue 12–3, 4:30–8
        3: [],                        // Wed closed
        4: [[720, 900], [990, 1200]], // Thu 12–3, 4:30–8
        5: [[720, 900], [960, 1260]], // Fri 12–3, 4–9
        6: [[720, 1260]]              // Sat 12–9
      };
      var BUFFER = 60; // last reservation this many minutes before close
      var resFirstSunClosed = true;
      var resClosed = []; // one-off closures: ['YYYY-MM-DD', …]
      var resNoRes = [], resNoResWhy = {}; // open, but no online bookings that day
      try {
        var shRaw = document.getElementById('service-hours');
        if (shRaw) {
          var shCfg = JSON.parse(shRaw.textContent);
          if (shCfg.hours) WIN = shCfg.hours;
          if (typeof shCfg.buffer === 'number') BUFFER = shCfg.buffer;
          resFirstSunClosed = !!shCfg.firstSundayClosed;
          if (Array.isArray(shCfg.closed)) resClosed = shCfg.closed;
          if (Array.isArray(shCfg.noRes)) resNoRes = shCfg.noRes;
          if (shCfg.noResReasons && typeof shCfg.noResReasons === 'object') resNoResWhy = shCfg.noResReasons;
        }
      } catch (e) {}
      var WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var MO_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      function longDate(iso) {
        var q = String(iso).split('-'); var dd = new Date(+q[0], +q[1] - 1, +q[2]);
        return WD_LONG[dd.getDay()] + ', ' + MO_LONG[dd.getMonth()] + ' ' + dd.getDate();
      }
      // The guest's own today — the closure list is written in restaurant dates.
      function todayISO() {
        var n = new Date();
        return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
      }
      var STEP = 30;
      function fmt(m) {
        var h = Math.floor(m / 60), mm = m % 60, ap = h < 12 ? 'AM' : 'PM', hh = h % 12;
        if (hh === 0) hh = 12;
        return hh + ':' + String(mm).padStart(2, '0') + ' ' + ap;
      }
      function update() {
        var v = dateInput.value;
        if (msg) msg.textContent = '';
        if (!v) {
          timeSel.innerHTML = '<option value="">Pick a date first</option>';
          timeSel.disabled = true;
          // Closed today? Say it on arrival rather than letting a guest fill the
          // whole form, pick today, and bounce off it at the last step.
          var t = todayISO();
          if (msg && resClosed.indexOf(t) > -1) msg.textContent = "We're closed today (" + longDate(t) + ") — you can still book any other day.";
          return;
        }
        // A one-off closure beats the weekly hours — shut is shut.
        if (resClosed.indexOf(v) > -1) {
          timeSel.innerHTML = '<option value="">Closed — choose another day</option>';
          timeSel.disabled = true;
          if (msg) msg.textContent = "We're closed on " + longDate(v) + " — please choose another day, or give us a call and we'll help.";
          return;
        }
        // Open that day, but the online book is shut (a private event, a buyout).
        if (resNoRes.indexOf(v) > -1) {
          timeSel.innerHTML = '<option value="">No online bookings — choose another day</option>';
          timeSel.disabled = true;
          if (msg) msg.textContent = "We're not taking online reservations on " + longDate(v) +
            (resNoResWhy[v] ? ' (' + resNoResWhy[v] + ')' : '') + " — please choose another day, or give us a call.";
          return;
        }
        var p = v.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]);
        var dow = d.getDay();
        var firstSun = resFirstSunClosed && (dow === 0 && d.getDate() <= 7);
        var wins = WIN[dow] || [];
        if (firstSun || !wins.length) {
          timeSel.innerHTML = '<option value="">Closed — choose another day</option>';
          timeSel.disabled = true;
          if (msg) msg.textContent = firstSun
            ? "We're closed the first Sunday of every month — please choose another Sunday."
            : "We're closed that day — please choose another.";
          return;
        }
        timeSel.disabled = false;
        var opts = '<option value="">Select a time</option>';
        wins.forEach(function (w) {
          for (var t = w[0]; t <= w[1] - BUFFER; t += STEP) opts += '<option value="' + fmt(t) + '">' + fmt(t) + '</option>';
        });
        timeSel.innerHTML = opts;
      }
      var today = new Date();
      dateInput.min = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
      dateInput.addEventListener('change', update);
      update();
    })();

    /* ---- Notebook slider (auto-advance + swipe + dots) ---- */
    document.querySelectorAll('[data-note-slider]').forEach(function (slider) {
      var track = slider.querySelector('[data-note-track]');
      var dotsWrap = slider.querySelector('[data-note-dots]');
      if (!track || !dotsWrap) return;
      var n = track.children.length;
      if (n < 2) return;
      var idx = 0, timer = null, scrollT = null;
      var dots = [];
      for (var i = 0; i < n; i++) {
        (function (i) {
          var b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-label', 'Notebook page ' + (i + 1));
          b.addEventListener('click', function () { go(i, true); });
          dotsWrap.appendChild(b);
          dots.push(b);
        })(i);
      }
      function setActive(i) {
        idx = i;
        for (var k = 0; k < n; k++) dots[k].setAttribute('aria-current', k === i ? 'true' : 'false');
      }
      function go(i, user) {
        i = (i + n) % n;
        track.scrollTo({ left: track.clientWidth * i, behavior: 'smooth' });
        setActive(i);
        if (user) restart();
      }
      function start() {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        timer = setInterval(function () { go(idx + 1); }, 5000);
      }
      function stop() { if (timer) { clearInterval(timer); timer = null; } }
      function restart() { stop(); start(); }
      track.addEventListener('scroll', function () {
        clearTimeout(scrollT);
        scrollT = setTimeout(function () {
          var i = Math.round(track.scrollLeft / track.clientWidth);
          if (i !== idx) setActive(i);
        }, 120);
      }, { passive: true });
      ['mouseenter', 'touchstart', 'pointerdown'].forEach(function (ev) { slider.addEventListener(ev, stop, { passive: true }); });
      ['mouseleave', 'touchend'].forEach(function (ev) { slider.addEventListener(ev, start, { passive: true }); });
      setActive(0);
      start();
    });

    /* ---- Booking calendar ---- */
    var WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var MO_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    function calIso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function isFirstWeekdayOfMonth(d) { return d.getDate() <= 7; }

    document.querySelectorAll('.cal').forEach(function (cal) {
      var weekday = parseInt(cal.dataset.calWeekday, 10);
      var blockFirst = cal.dataset.calBlockFirst === '1';
      var count = parseInt(cal.dataset.calWeeks, 10) || 8;
      var startISO = cal.dataset.calStart;
      var input = cal.querySelector('input[data-cal-input]');
      var titleEl = cal.querySelector('[data-cal-title]');
      var gridEl = cal.querySelector('[data-cal-grid]');
      var selEl = cal.querySelector('[data-cal-selected]');
      var defaultPrompt = selEl ? selEl.innerHTML : '';
      var prevBtn = cal.querySelector('[data-cal-prev]');
      var nextBtn = cal.querySelector('[data-cal-next]');
      if (!input || !gridEl) return;

      var today = new Date(); today.setHours(0, 0, 0, 0);
      var begin = today;
      if (startISO) { var p = startISO.split('-'); var s = new Date(+p[0], +p[1] - 1, +p[2]); if (s > begin) begin = new Date(s); }
      var cur = new Date(begin);
      while (cur.getDay() !== weekday) cur.setDate(cur.getDate() + 1);
      var allowed = [], guard = 0;
      while (allowed.length < count && guard < 400) {
        guard++;
        if (!(blockFirst && isFirstWeekdayOfMonth(cur))) allowed.push(calIso(cur));
        cur.setDate(cur.getDate() + 7);
      }
      if (!allowed.length) return;
      var allowedSet = {}; allowed.forEach(function (a) { allowedSet[a] = 1; });
      function ymd(str) { return new Date(+str.slice(0, 4), +str.slice(5, 7) - 1, +str.slice(8, 10)); }
      var firstD = ymd(allowed[0]), lastD = ymd(allowed[allowed.length - 1]);
      var view = new Date(firstD.getFullYear(), firstD.getMonth(), 1);
      var minView = new Date(firstD.getFullYear(), firstD.getMonth(), 1);
      var maxView = new Date(lastD.getFullYear(), lastD.getMonth(), 1);

      function select(key, d) {
        input.value = key;
        if (selEl) selEl.innerHTML = 'Selected: <strong>' + WD_LONG[d.getDay()] + ', ' + MO_LONG[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + '</strong>';
        render();
      }
      function render() {
        if (titleEl) titleEl.textContent = MO_LONG[view.getMonth()] + ' ' + view.getFullYear();
        if (prevBtn) prevBtn.disabled = view <= minView;
        if (nextBtn) nextBtn.disabled = view >= maxView;
        gridEl.innerHTML = '';
        var firstDay = new Date(view.getFullYear(), view.getMonth(), 1).getDay();
        var daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
        var i;
        for (i = 0; i < firstDay; i++) { var e = document.createElement('div'); e.className = 'cal__cell cal__cell--empty'; gridEl.appendChild(e); }
        for (var day = 1; day <= daysInMonth; day++) {
          var d = new Date(view.getFullYear(), view.getMonth(), day);
          var key = calIso(d), cell;
          if (allowedSet[key]) {
            cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'cal__cell cal__cell--open' + (input.value === key ? ' cal__cell--selected' : '');
            cell.addEventListener('click', (function (k, dt) { return function () { select(k, dt); }; })(key, d));
          } else if (blockFirst && d.getDay() === weekday && isFirstWeekdayOfMonth(d) && d >= today) {
            cell = document.createElement('div');
            cell.className = 'cal__cell cal__cell--blocked';
            cell.title = 'Closed — first ' + WD_LONG[weekday] + ' of the month';
          } else {
            cell = document.createElement('div');
            cell.className = 'cal__cell cal__cell--muted';
          }
          cell.textContent = day;
          gridEl.appendChild(cell);
        }
      }
      if (prevBtn) prevBtn.addEventListener('click', function () { if (view > minView) { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); } });
      if (nextBtn) nextBtn.addEventListener('click', function () { if (view < maxView) { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); } });
      render();

      var form = cal.closest('form');
      if (form) {
        form.addEventListener('submit', function (e) {
          if (!input.value) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (selEl) selEl.innerHTML = '<strong style="color:var(--terracotta);">Please pick a date above before continuing.</strong>';
            cal.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, true);
      }
    });
  });
})();
