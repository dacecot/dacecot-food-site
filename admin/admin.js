/* da Cecot — Site Manager (admin) SPA. Vanilla JS, no dependencies.
   Talks to /api/admin/* with the session cookie; mutations carry X-CSRF-Token. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var state = { csrf: null, email: null, groups: null, content: {}, base: {}, active: null, store: null, saving: null, dirty: {}, mustChange: false, canChange: false, unread: 0, notifications: [], _bellTimer: null, pushConfigured: false, vapidKey: '', pushOn: false, deferredInstall: null, _pwaInit: false };

  /* ---------- helpers ---------- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'html') el.innerHTML = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on' && typeof attrs[k] === 'function') el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (opts.csrf && state.csrf) headers['X-CSRF-Token'] = state.csrf;
    return fetch('/api/admin/' + path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
  }
  // A refused save stays up long enough to read (sticky = 12 s, or until the next
  // toast); before 2026-12-01 every message vanished after 3.2 s, which is how
  // a refused hours edit looked like "it just didn't save".
  function toast(msg, kind, sticky) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'toast ' + (kind || ''); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, sticky ? 12000 : 3200);
  }
  // The server names the field it refused (api/admin/content.js → { field }):
  // put the sentence under that field and take her to it.
  function clearFieldErrors() {
    Array.prototype.forEach.call(document.querySelectorAll('.field-error'), function (el) { el.parentNode.removeChild(el); });
    Array.prototype.forEach.call(document.querySelectorAll('.field--error'), function (el) { el.classList.remove('field--error'); });
  }
  function showFieldError(key, msg) {
    var input = document.getElementById('f-' + key);
    var wrap = input && input.closest('.field');
    if (!wrap) return;
    wrap.classList.add('field--error');
    wrap.appendChild(h('p', { class: 'field-error', role: 'alert', text: msg }));
    input.focus();
    wrap.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ---------- boot ---------- */
  function boot() {
    api('auth?action=session').then(function (r) {
      if (r.body && r.body.authed) {
        state.csrf = r.body.csrf; state.email = r.body.email;
        state.mustChange = !!r.body.mustChange; state.canChange = !!r.body.canChange;
        loadDashboard();
      }
      else renderLogin(r.body && r.body.configured === false);
    }).catch(function () { renderLogin(false); });
  }

  /* ---------- login ---------- */
  function renderLogin(notConfigured) {
    var emailField = h('div', { class: 'field' }, [
      h('label', { for: 'lg-email', text: 'Email' }),
      h('input', { id: 'lg-email', type: 'email', autocomplete: 'username', placeholder: 'you@dacecotfood.com' })
    ]);
    var pwField = h('div', { class: 'field' }, [
      h('label', { for: 'lg-pw', text: 'Password' }),
      h('input', { id: 'lg-pw', type: 'password', autocomplete: 'current-password', placeholder: '••••••••' })
    ]);
    var errBox = h('div', { class: 'msg msg--err' });
    var btn = h('button', { class: 'btn btn--full', type: 'submit', text: 'Sign in' });
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault();
      errBox.classList.remove('show');
      var email = document.getElementById('lg-email').value.trim();
      var password = document.getElementById('lg-pw').value;
      if (!password) { errBox.textContent = 'Please enter your password.'; errBox.classList.add('show'); return; }
      btn.disabled = true; btn.textContent = 'Signing in…';
      api('auth?action=login', { method: 'POST', body: { email: email, password: password } }).then(function (r) {
        if (r.status === 200 && r.body.ok) {
          state.csrf = r.body.csrf;
          state.mustChange = !!r.body.mustChange; state.canChange = !!r.body.canChange;
          loadDashboard();
        }
        else { errBox.textContent = r.body.error || 'Sign in failed.'; errBox.classList.add('show'); btn.disabled = false; btn.textContent = 'Sign in'; }
      }).catch(function () { errBox.textContent = 'Network error. Please try again.'; errBox.classList.add('show'); btn.disabled = false; btn.textContent = 'Sign in'; });
    } }, [emailField, pwField, btn, errBox]);

    var card = h('div', { class: 'login-card' }, [
      h('div', { class: 'logo', text: 'da Cecot' }),
      h('p', { class: 'sub', text: 'Site Manager — sign in to edit your website.' }),
      notConfigured
        ? h('div', { class: 'msg msg--err show', text: 'Admin isn’t set up yet. Your developer needs to set the admin password first.' })
        : form
    ]);
    app.innerHTML = ''; app.appendChild(h('div', { class: 'login-wrap' }, [card]));
  }

  /* ---------- dashboard ---------- */
  function loadDashboard() {
    if (state.mustChange && state.canChange) { renderChangePassword(true); return; }
    api('content').then(function (r) {
      if (r.status !== 200) { renderLogin(false); return; }
      state.groups = r.body.groups; state.content = r.body.content || {}; state.base = JSON.parse(JSON.stringify(state.content));
      state.store = r.body.store; state.saving = r.body.saving || null; state.active = '__reservations'; state.dirty = {};
      renderShell();
      startBell();
    });
  }

  /* ---------- notification bell ---------- */
  function refreshUnread() {
    return api('orders?sub=notify').then(function (r) {
      if (r.status === 200 && r.body && r.body.ok) {
        var prev = state.unread;
        state.unread = r.body.unread || 0;
        state.notifications = r.body.items || [];
        if (r.body.push) { state.pushConfigured = !!r.body.push.configured; state.vapidKey = r.body.push.publicKey || ''; }
        // Only touch the badge if the count changed and we're not already on the
        // notifications view (which re-renders itself).
        if (prev !== state.unread && state.active !== '__notifications' && state.active !== '__pastificio') {
          var badgeHost = document.querySelector('.navbtn--bell');
          if (badgeHost) renderShell();
        }
      }
    }).catch(function () {});
  }
  function startBell() {
    refreshUnread();
    if (!state._bellTimer) state._bellTimer = setInterval(refreshUnread, 60000);
    initPwa();
  }

  /* ---------- PWA: install prompt + web push (Android) ---------- */
  function urlB64ToU8(s) {
    var pad = '='.repeat((4 - (s.length % 4)) % 4);
    var b = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(b); var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }
  function initPwa() {
    if (state._pwaInit) return; state._pwaInit = true;
    if ('serviceWorker' in navigator) {
      // Default scope = the script's directory (/admin/). We don't need to
      // control the page (no offline cache), only a registration to push to, so
      // this avoids the broader-scope rejection and needs no special header.
      navigator.serviceWorker.register('/admin/sw.js').then(function (reg) {
        state._swreg = reg;
        return reg.pushManager.getSubscription();
      }).then(function (sub) { state.pushOn = !!sub; if (state.active === '__notifications') renderShell(); }).catch(function () {});
      navigator.serviceWorker.addEventListener('message', function (ev) {
        if (ev.data && ev.data.notif != null) goToLink(ev.data.notif);
      });
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); state.deferredInstall = e;
      if (state.active === '__notifications') renderShell();
    });
    window.addEventListener('appinstalled', function () { state.deferredInstall = null; });
    // A notification tap may open /admin#<link>.
    if (location.hash && location.hash.length > 1) {
      setTimeout(function () { goToLink(location.hash.slice(1)); }, 50);
    }
  }
  function installApp() {
    var e = state.deferredInstall; if (!e) return;
    e.prompt(); e.userChoice.then(function () { state.deferredInstall = null; renderShell(); });
  }
  function enablePush(btn) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) { toast('This browser can’t send phone alerts.', 'err'); return; }
    if (!state.pushConfigured || !state.vapidKey) { toast('Phone alerts aren’t switched on yet — ask your developer to add the keys.', 'err'); return; }
    if (btn) btn.disabled = true;
    var regP = state._swreg ? Promise.resolve(state._swreg) : navigator.serviceWorker.register('/admin/sw.js');
    regP.then(function (reg) {
      state._swreg = reg;
      return Notification.requestPermission().then(function (perm) {
        if (perm !== 'granted') { toast('Alerts are blocked — allow notifications for this site in your browser settings.', 'err'); return null; }
        return reg.pushManager.getSubscription().then(function (existing) {
          return existing || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToU8(state.vapidKey) });
        });
      });
    }).then(function (sub) {
      if (!sub) return;
      return api('orders?sub=notify', { method: 'POST', csrf: true, body: { action: 'subscribe', subscription: sub } }).then(function (r) {
        if (r.status === 200 && r.body.ok) { state.pushOn = true; toast('Phone alerts are on for this device.', 'ok'); renderShell(); }
        else toast('Could not turn on alerts — please try again.', 'err');
      });
    }).catch(function () { toast('Could not turn on alerts — please try again.', 'err'); })
      .finally(function () { if (btn) btn.disabled = false; });
  }
  // Jump to the view a notification points at (e.g. 'reservations:requests').
  function goToLink(link) {
    var parts = String(link || '').split(':');
    var view = parts[0];
    if (view === 'reservations') { state.active = '__reservations'; if (parts[1]) resView = parts[1]; }
    else if (view === 'classes') state.active = '__classes';
    else if (view === 'orders') state.active = '__orders';
    else if (view === 'content' && state.groups && state.groups.some(function (g) { return g.id === parts[1]; })) state.active = parts[1];
    else state.active = '__orders';
    renderShell();
  }

  function renderNotifications(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Alerts' }),
      h('p', { text: 'New reservations, orders, class bookings and reminders — newest first.' })
    ]));
    var items = state.notifications || [];

    // Install + phone-alerts controls (shown when the device/browser supports them).
    var controls = h('div', { class: 'pwa-controls' }, []);
    if (state.deferredInstall) {
      controls.appendChild(h('button', { class: 'btn btn--sm', text: '📲 Install this app', onclick: function () { installApp(); } }));
    }
    var canPush = ('serviceWorker' in navigator) && ('PushManager' in window);
    if (canPush) {
      if (state.pushOn) controls.appendChild(h('span', { class: 'pwa-ok', text: '🔔 Phone alerts on for this device' }));
      else if (state.pushConfigured) controls.appendChild(h('button', { class: 'btn btn--sm btn--green', text: 'Turn on phone alerts', onclick: function () { enablePush(this); } }));
      else controls.appendChild(h('span', { class: 'help', text: 'Phone alerts can be switched on once your developer adds the keys.' }));
    }
    if (controls.childNodes.length) main.appendChild(controls);

    var head = h('div', { class: 'filter-row' }, [
      h('button', { class: 'btn btn--sm btn--ghost', text: 'Mark all read', onclick: function () {
        api('orders?sub=notify', { method: 'POST', csrf: true, body: { action: 'read_all' } }).then(function () { state.unread = 0; refreshUnread().then(function () { renderShell(); }); });
      } })
    ]);
    main.appendChild(head);

    if (!items.length) { main.appendChild(h('div', { class: 'card', text: 'No alerts yet — new bookings will show up here.' })); return; }
    var list = h('div', { class: 'card res-day' }, []);
    items.forEach(function (n) {
      var when = ''; try { when = new Date(n.at).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) {}
      list.appendChild(h('div', { class: 'notif' + (n.read ? '' : ' notif--unread'), onclick: function () {
        if (!n.read) api('orders?sub=notify', { method: 'POST', csrf: true, body: { action: 'read', ids: [n.id] } }).then(function () { refreshUnread(); });
        goToLink(n.link);
      } }, [
        h('div', { class: 'notif__main' }, [
          h('strong', { text: n.title }),
          n.body ? h('span', { class: 'notif__body', text: n.body }) : null
        ]),
        h('span', { class: 'notif__when', text: when })
      ]));
    });
    main.appendChild(list);
  }

  /* ---------- forced password change (first login on the starting password) ---------- */
  function renderChangePassword(forced) {
    var curField = h('div', { class: 'field' }, [
      h('label', { for: 'pw-cur', text: 'Current password' }),
      h('input', { id: 'pw-cur', type: 'password', autocomplete: 'current-password' })
    ]);
    var newField = h('div', { class: 'field' }, [
      h('label', { for: 'pw-new', text: 'New password' }),
      h('input', { id: 'pw-new', type: 'password', autocomplete: 'new-password', placeholder: 'At least 10 characters' })
    ]);
    var new2Field = h('div', { class: 'field' }, [
      h('label', { for: 'pw-new2', text: 'Repeat new password' }),
      h('input', { id: 'pw-new2', type: 'password', autocomplete: 'new-password' })
    ]);
    var errBox = h('div', { class: 'msg msg--err' });
    var btn = h('button', { class: 'btn btn--full', type: 'submit', text: 'Set new password' });
    var form = h('form', { onsubmit: function (e) {
      e.preventDefault();
      errBox.classList.remove('show');
      var cur = document.getElementById('pw-cur').value;
      var nw = document.getElementById('pw-new').value;
      var nw2 = document.getElementById('pw-new2').value;
      if (nw.length < 10) { errBox.textContent = 'Please choose a password of at least 10 characters.'; errBox.classList.add('show'); return; }
      if (nw !== nw2) { errBox.textContent = 'The two passwords don’t match.'; errBox.classList.add('show'); return; }
      btn.disabled = true; btn.textContent = 'Saving…';
      api('auth?action=password', { method: 'POST', csrf: true, body: { current: cur, next: nw } }).then(function (r) {
        if (r.status === 200 && r.body.ok) { state.csrf = r.body.csrf; state.mustChange = false; toast('Password updated!', 'ok'); loadDashboard(); }
        else { errBox.textContent = r.body.error || 'Could not change the password.'; errBox.classList.add('show'); btn.disabled = false; btn.textContent = 'Set new password'; }
      }).catch(function () { errBox.textContent = 'Network error — please try again.'; errBox.classList.add('show'); btn.disabled = false; btn.textContent = 'Set new password'; });
    } }, [curField, newField, new2Field, btn, errBox]);

    var card = h('div', { class: 'login-card' }, [
      h('div', { class: 'logo', text: 'da Cecot' }),
      h('p', { class: 'sub', text: forced
        ? 'Welcome! Before you start, please set your own password — the starting password is shared and needs to be replaced.'
        : 'Change your password.' }),
      form
    ]);
    app.innerHTML = ''; app.appendChild(h('div', { class: 'login-wrap' }, [card]));
  }

  function renderShell() {
    var nav = h('nav', { class: 'side' }, []);
    nav.appendChild(h('div', { class: 'logo', text: 'da Cecot' }));
    // The notification bell — new reservations, orders, class bookings, cutoffs.
    var bellKids = [h('span', { class: 'ic', text: '🔔' }), h('span', { text: 'Alerts' })];
    if (state.unread > 0) bellKids.push(h('span', { class: 'bell-badge', text: state.unread > 99 ? '99+' : String(state.unread) }));
    nav.appendChild(h('button', { class: 'navbtn navbtn--bell' + (state.active === '__notifications' ? ' active' : ''), onclick: function () { state.active = '__notifications'; renderShell(); } }, bellKids));
    // Reservations + Orders first — the day-to-day views.
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__reservations' ? ' active' : ''), onclick: function () { state.active = '__reservations'; renderShell(); } }, [
      h('span', { class: 'ic', text: '🍽️' }), h('span', { text: 'Reservations' })
    ]));
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__orders' ? ' active' : ''), onclick: function () { state.active = '__orders'; renderShell(); } }, [
      h('span', { class: 'ic', text: '🧾' }), h('span', { text: 'Orders & Bookings' })
    ]));
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__classes' ? ' active' : ''), onclick: function () { state.active = '__classes'; renderShell(); } }, [
      h('span', { class: 'ic', text: '🍝' }), h('span', { text: 'Pasta Classes' })
    ]));
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__contacts' ? ' active' : ''), onclick: function () { state.active = '__contacts'; renderShell(); } }, [
      h('span', { class: 'ic', text: '👥' }), h('span', { text: 'Contacts' })
    ]));
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__analytics' ? ' active' : ''), onclick: function () { state.active = '__analytics'; renderShell(); } }, [
      h('span', { class: 'ic', text: '📈' }), h('span', { text: 'Analytics' })
    ]));
    nav.appendChild(h('button', { class: 'navbtn' + (state.active === '__pastificio' ? ' active' : ''), onclick: function () { state.active = '__pastificio'; renderShell(); } }, [
      h('span', { class: 'ic', text: '📦' }), h('span', { text: 'Pastificio — Inventory' })
    ]));
    state.groups.forEach(function (g) {
      nav.appendChild(h('button', { class: 'navbtn' + (state.active === g.id ? ' active' : ''), onclick: function () { state.active = g.id; renderShell(); } }, [
        h('span', { class: 'ic', text: g.icon || '•' }), h('span', { text: g.title })
      ]));
    });
    nav.appendChild(h('div', { class: 'spacer' }));
    nav.appendChild(h('a', { class: 'navbtn', href: '/', target: '_blank' }, [h('span', { class: 'ic', text: '🔗' }), h('span', { text: 'View site' })]));
    if (state.email) nav.appendChild(h('div', { class: 'who', text: state.email }));
    nav.appendChild(h('button', { class: 'navbtn', onclick: logout }, [h('span', { class: 'ic', text: '↩' }), h('span', { text: 'Sign out' })]));

    var main = h('main', { class: 'main' }, []);
    // Still on the shared starting password but the database isn't connected yet
    // (a change can't be stored) — warn loudly instead of blocking her out.
    if (state.mustChange && !state.canChange) {
      main.appendChild(h('div', { class: 'notice', text: '⚠ You are using the shared starting password. As soon as the database is connected you will be asked to set your own.' }));
    }
    // Publishing is broken (usually an expired or under-permissioned GitHub
    // token). Say so on arrival — the alternative is her writing the edit,
    // pressing Save, and finding out then.
    if (state.saving && state.saving.ok === false && state.saving.reason) {
      main.appendChild(h('div', { class: 'notice', text: '⚠ ' + state.saving.reason + ' Reservations, classes, orders and contacts are unaffected — it is only Site Content that cannot publish.' }));
    }
    if (state.active === '__notifications') renderNotifications(main);
    else if (state.active === '__orders') renderOrders(main);
    else if (state.active === '__reservations') renderReservations(main);
    else if (state.active === '__classes') renderClasses(main);
    else if (state.active === '__contacts') renderContacts(main);
    else if (state.active === '__analytics') renderAnalytics(main);
    else if (state.active === '__pastificio') renderPastificio(main);
    else renderGroup(main, state.groups.filter(function (g) { return g.id === state.active; })[0]);

    app.innerHTML = ''; app.appendChild(h('div', { class: 'shell' }, [nav, main]));
  }

  function logout() {
    api('auth?action=logout', { method: 'POST', csrf: true }).then(function () { state.csrf = null; renderLogin(false); });
  }

  /* ---------- Pastificio: weekly capacity, physical lots and movements ---------- */
  function renderPastificio(main) {
    main.appendChild(h('div',{class:'page-head'},[
      h('h1',{text:'Pastificio — Production & Inventory'}),
      h('p',{text:'Plan Market and Family Kitchen separately. Physical stock stays with its lot across weeks.'})
    ]));
    var host=h('div',{},[h('p',{text:'Loading inventory…'})]); main.appendChild(host);
    function readWeek(week) {
      host.textContent='Loading inventory…';
      api('orders?sub=pastificio'+(week?'&week='+encodeURIComponent(week):'')).then(function(r){
        if(r.status!==200) throw Error(r.body.error||'Could not load inventory.');
        state.pastificioWeek=r.body.week; draw(r.body);
      }).catch(function(e){host.textContent='';host.appendChild(h('div',{class:'notice',text:e.message}));host.appendChild(h('button',{class:'btn',text:'Retry',onclick:function(){readWeek(week);}}));});
    }
    function draw(data) {
      host.textContent='';
      var rows=data.rows, productMap={};
      rows.forEach(function(r){productMap[r.product]=r;});
      function card(title,children){return h('section',{class:'card'},[h('h2',{class:'card-title',text:title})].concat(children));}
      function text(s){return h('p',{class:'help',text:s});}
      function qty(n,unit){return unit==='g'?(n/1000).toLocaleString('en-CA',{maximumFractionDigits:3})+' kg':n+' portions';}
      function field(label,el){return h('div',{class:'field'},[h('label',{},[label,el])]);}
      function row(children){return h('div',{class:'field-row'},children);}
      function input(type,attrs){return h('input',Object.assign({type:type,required:'required',style:'display:block;width:100%;margin-top:6px'},attrs||{}));}
      function select(options){return h('select',{style:'display:block;width:100%;margin-top:6px',required:'required'},options.map(function(o){return h('option',{value:o[0],text:o[1]});}));}
      function pickProduct(){return select(rows.map(function(r){return [r.product,r.product];}));}
      function amount(el,product){var n=Number(el.value);return productMap[product].unit==='g'?Math.round(n*1000):n;}
      function numeric(){return input('number',{min:'0',step:'0.001',max:'1000',value:'0'});}
      function configureNumber(el,unit){el.step=unit==='g'?'0.001':'1';el.max=unit==='g'?'1000':'1000000';}
      function showAmount(el,n,u){configureNumber(el,u);el.value=u==='g'?n/1000:n;}
      function form(fields,label,getBody) {
        var submit=h('button',{class:'btn',type:'submit',text:label});
        var message=h('p',{role:'status',class:'help'});
        var signature='', requestId='';
        return h('form',{onsubmit:function(e){
          e.preventDefault(); if(submit.disabled) return;
          var body=getBody(); if(!body)return;
          var next=JSON.stringify(body);
          if(next!==signature){signature=next;requestId=crypto.randomUUID();}
          body.requestId=requestId; submit.disabled=true;message.textContent='Saving…';
          api('orders?sub=pastificio',{method:'POST',csrf:true,body:body}).then(function(r){
            if(r.status!==200||!r.body.ok) throw Error(r.body.error||'Could not save.');
            toast('Inventory saved.','ok');readWeek(data.week);
          }).catch(function(e){message.textContent=e.message;submit.disabled=false;});
        }},fields.concat([submit,message]));
      }
      function table(headers,body){
        return h('div',{style:'overflow-x:auto'},[h('table',{style:'width:100%;border-collapse:collapse;text-align:left;min-width:590px;font-size:.88rem'},[
          h('thead',{},[h('tr',{},headers.map(function(c){return h('th',{style:'padding:9px;border-bottom:2px solid var(--line);white-space:nowrap',text:c});}))]),
          h('tbody',{},body.map(function(r){return h('tr',{},r.map(function(c){return h('td',{style:'padding:9px;border-bottom:1px solid var(--line);vertical-align:top',text:String(c)});}));}))
        ])]);
      }
      var week=input('date',{value:data.week});
      function shift(days){var d=new Date(data.week+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);readWeek(d.toISOString().slice(0,10));}
      host.appendChild(card('Production week',[row([
        field('Week beginning Monday',week),
        h('div',{style:'align-self:end;display:flex;gap:7px;flex-wrap:wrap'},[
          h('button',{class:'btn btn--ghost btn--sm',text:'Previous',onclick:function(){shift(-7);}}),
          h('button',{class:'btn btn--ghost btn--sm',text:'Next',onclick:function(){shift(7);}}),
          h('button',{class:'btn btn--ghost btn--sm',text:'Go',onclick:function(){if(week.value)readWeek(week.value);}})
        ])
      ]),text('Order quantities are from existing dashboard records; in-store sales and withdrawals must be recorded manually. Public checkout is not yet stock-limited.')]));
      if(!data.demand)host.appendChild(h('p',{class:'notice',text:'Online preorder data unavailable; check Orders & Bookings before planning.'}));
      else if(data.demand.exceptions.length)host.appendChild(h('p',{class:'notice',text:data.demand.exceptions.length+' open order(s) lack a mapped product, size or date. Review Orders & Bookings before planning.'}));
      var active=rows.filter(function(r){
        var d=data.demand&&data.demand.byProduct[r.product];
        return r.plan.market||r.plan.restaurant||r.produced.market||r.produced.restaurant||r.stock.market||r.stock.restaurant||d;
      });
      host.appendChild(card('Weekly allocations and available physical stock',[
        text('Plans and production refer to the selected week; usable stock shows all lots not past their recorded use-by date. Paid preorders are open orders due in the selected week, not deductions from physical stock.'),
        active.length?table(['Pasta','Market plan','Restaurant plan','Produced M / R','Paid / other orders','Market stock','Restaurant stock'],active.map(function(r){var d=data.demand&&data.demand.byProduct[r.product]||{paid:0,pending:0};return [r.product,qty(r.plan.market,r.unit),qty(r.plan.restaurant,r.unit),qty(r.produced.market,r.unit)+' / '+qty(r.produced.restaurant,r.unit),data.demand?qty(d.paid,r.unit)+' / '+qty(d.pending,r.unit):'Unavailable',qty(r.stock.market,r.unit),qty(r.stock.restaurant,r.unit)];})):text('No plan or inventory recorded yet. Start below.')
      ]));
      var pp=pickProduct(), pm=numeric(), pr=numeric(), pl=h('p',{class:'help'});
      function planFields(){var r=productMap[pp.value];showAmount(pm,r.plan.market,r.unit);showAmount(pr,r.plan.restaurant,r.unit);pl.textContent=r.unit==='g'?'Enter capacity in kg (e.g. 5.450).':'Enter whole portions.';}
      pp.addEventListener('change',planFields);planFields();
      host.appendChild(card('Set weekly maximums',[form([field('Pasta',pp),pl,row([field('Market maximum',pm),field('Family Kitchen maximum',pr)])],'Save allocation',function(){return {action:'plan',week:data.week,product:pp.value,market:amount(pm,pp.value),restaurant:amount(pr,pp.value)};})]));
      var bp=pickProduct(), bm=numeric(), br=numeric(), bl=h('p',{class:'help'});
      function batchFields(){var r=productMap[bp.value];configureNumber(bm,r.unit);configureNumber(br,r.unit);bl.textContent=r.unit==='g'?'Enter actual weights in kg.':'Enter actual whole portions.';}
      bp.addEventListener('change',batchFields);batchFields();
      var lot=input('text',{maxlength:64,placeholder:'TAG-20270113-01'}), date=input('date',{value:data.today,max:data.today}), expiry=input('date'), operator=input('text',{maxlength:100}), ingredients=input('text',{maxlength:1000,placeholder:'Flour batch / eggs batch / supplier lots'}), storage=select([['Refrigerated','Refrigerated'],['Frozen','Frozen'],['Other documented storage','Other documented storage']]);
      host.appendChild(card('Record a production lot',[text('Set maximums for the production date’s week first. Record actual production, ingredient lot references, storage and the verified use-by date.'),form([row([field('Pasta',bp),field('Unique lot code',lot)]),row([field('Production date',date),field('Use-by date',expiry)]),bl,row([field('Market allocation',bm),field('Family Kitchen allocation',br)]),row([field('Operator',operator),field('Storage',storage)]),field('Ingredient / supplier lot references',ingredients)],'Record lot',function(){return {action:'batch',product:bp.value,lot:lot.value,date:date.value,expiry:expiry.value,market:amount(bm,bp.value),restaurant:amount(br,bp.value),operator:operator.value,ingredients:ingredients.value,storage:storage.value};})]));
      var lots=data.batches.filter(function(b){return b.marketRemaining||b.restaurantRemaining;});
      host.appendChild(card('Physical lots',[lots.length?table(['Lot / pasta','Made / use-by','Operator / storage','Market','Restaurant','Ingredient lots'],lots.map(function(b){var u=productMap[b.product].unit;return [b.lot+' · '+b.product,b.date+' / '+b.expiry+(b.expiry<data.today?' · past use-by':''),b.operator+' / '+b.storage,qty(b.marketRemaining,u),qty(b.restaurantRemaining,u),b.ingredients];})):text('No remaining physical lots.')]));
      if(lots.length){
        var ml=select(lots.map(function(b){return [b.lot,b.lot+' · '+b.product];})), kind=select([['transfer','Internal transfer'],['sale','Market sale / fulfilled preorder'],['consumption','Restaurant consumption'],['waste','Waste']]), from=select([['market','Market'],['restaurant','Family Kitchen']]), to=select([['restaurant','Family Kitchen'],['market','Market']]), ma=numeric(), mn=input('text',{maxlength:500}), mh=h('p',{class:'help'});
        mn.required=false;ma.min='0.001';
        var tofield=field('To',to);
        function moveFields(){var b=lots.find(function(b){return b.lot===ml.value;});if(kind.value==='sale')from.value='market';if(kind.value==='consumption')from.value='restaurant';from.disabled=kind.value==='sale'||kind.value==='consumption';tofield.hidden=kind.value!=='transfer';to.value=from.value==='market'?'restaurant':'market';var u=productMap[b.product].unit;configureNumber(ma,u);ma.min=u==='g'?'0.001':'1';mh.textContent='Remaining at source: '+qty(b[from.value+'Remaining'],u)+' — enter '+(u==='g'?'kg':'portions')+'.';mn.required=kind.value==='waste';}
        [ml,kind,from].forEach(function(el){el.addEventListener('change',moveFields);});moveFields();
        host.appendChild(card('Record inventory movement',[form([row([field('Lot',ml),field('Movement',kind)]),row([field('From',from),tofield]),mh,row([field('Quantity',ma),field('Reference / waste reason',mn)])],'Record movement',function(){var b=lots.find(function(b){return b.lot===ml.value;});return {action:'movement',lot:ml.value,kind:kind.value,from:from.value,to:to.value,amount:amount(ma,b.product),note:mn.value};})]));
      }
      var history=data.history;
      host.appendChild(card('Activity log — selected week',[history.length?table(['Recorded','Action','Product / lot','Details','Recorded by'],history.map(function(e){var u=productMap[e.product].unit, detail=e.action==='movement'?qty(e.amount,u)+' '+e.kind+' from '+e.from+(e.to?' to '+e.to:'')+(e.note?' · '+e.note:''):'Market '+qty(e.market,u)+' / Restaurant '+qty(e.restaurant,u);return [e.recordedAt?new Date(e.recordedAt).toLocaleString('en-CA',{timeZone:'America/Edmonton'}):'',e.action,e.product+(e.lot?' · '+e.lot:''),detail,e.recordedBy||'admin'];})):text('No activity this week.')]));
    }
    readWeek(state.pastificioWeek);
  }


  /* ---------- group form ---------- */
  function renderGroup(main, group) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: group.title }),
      group.intro ? h('p', { text: group.intro }) : null
    ]));
    var card = h('div', { class: 'card' }, []);
    group.fields.forEach(function (f) { card.appendChild(renderField(f)); });
    main.appendChild(card);

    var saveBtn = h('button', { class: 'btn', text: 'Save changes', onclick: function () { saveGroup(group, saveBtn); } });
    var dirtyLbl = h('span', { class: 'dirty' });
    var bar = h('div', { class: 'savebar' }, [saveBtn, dirtyLbl]);
    main.appendChild(bar);
    updateDirtyLabel(dirtyLbl);
    main._dirtyLbl = dirtyLbl;
  }

  function fieldWrap(f, control, extra) {
    return h('div', { class: 'field' }, [
      h('label', { for: 'f-' + f.key, text: f.label }),
      control,
      extra || null,
      f.help ? h('p', { class: 'help', text: f.help }) : null
    ]);
  }
  function markDirty(key, val) { state.content[key] = val; state.dirty[key] = JSON.stringify(val) !== JSON.stringify(state.base[key]); refreshDirty(); }
  function refreshDirty() {
    var lbl = document.querySelector('.savebar .dirty'); if (lbl) updateDirtyLabel(lbl);
  }
  function updateDirtyLabel(lbl) {
    var n = Object.keys(state.dirty).filter(function (k) { return state.dirty[k]; }).length;
    lbl.textContent = n ? (n + ' unsaved change' + (n > 1 ? 's' : '')) : 'All changes saved';
  }

  function renderField(f) {
    var val = state.content[f.key];
    if (f.type === 'textarea') {
      var ta = h('textarea', { id: 'f-' + f.key, maxlength: f.maxlength || 5000, oninput: function () { markDirty(f.key, ta.value); } });
      ta.value = val == null ? '' : val;
      return fieldWrap(f, ta);
    }
    if (f.type === 'toggle') {
      var cb = h('input', { id: 'f-' + f.key, type: 'checkbox', oninput: function () { markDirty(f.key, cb.checked); } });
      cb.checked = !!val;
      return h('div', { class: 'field' }, [
        h('label', { class: 'toggle', for: 'f-' + f.key }, [cb, h('span', { text: f.label })]),
        f.help ? h('p', { class: 'help', text: f.help }) : null
      ]);
    }
    if (f.type === 'number') {
      var ni = h('input', { id: 'f-' + f.key, type: 'number', min: f.min, max: f.max, oninput: function () { markDirty(f.key, ni.value === '' ? '' : Number(ni.value)); } });
      ni.value = val == null ? '' : val;
      return fieldWrap(f, ni);
    }
    if (f.type === 'list') {
      var lta = h('textarea', { id: 'f-' + f.key, style: 'min-height:150px', oninput: function () { markDirty(f.key, lta.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)); } });
      lta.value = Array.isArray(val) ? val.join('\n') : '';
      return fieldWrap(f, lta);
    }
    if (f.type === 'image') {
      var img = h('img', { src: '/' + (val || ''), alt: '' });
      var fileIn = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', style: 'display:none' });
      var upBtn = h('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Upload new photo', onclick: function () { fileIn.click(); } });
      fileIn.addEventListener('change', function () {
        var file = fileIn.files && fileIn.files[0]; if (!file) return;
        if (file.size > 3 * 1024 * 1024) { toast('Please choose an image under 3 MB.', 'err'); return; }
        upBtn.disabled = true; upBtn.textContent = 'Uploading…';
        var reader = new FileReader();
        reader.onload = function () {
          api('upload', { method: 'POST', csrf: true, body: { data: reader.result, filename: file.name } }).then(function (r) {
            if (r.status === 200 && r.body.ok) { img.src = '/' + r.body.path + '?t=' + Date.now(); markDirty(f.key, r.body.path); toast('Photo uploaded — remember to Save.', 'ok'); }
            else toast(r.body.error || 'Upload failed.', 'err');
          }).catch(function () { toast('Upload failed.', 'err'); }).finally(function () { upBtn.disabled = false; upBtn.textContent = 'Upload new photo'; });
        };
        reader.readAsDataURL(file);
      });
      return fieldWrap(f, h('div', { class: 'thumb' }, [img, upBtn]));
    }
    if (f.type === 'pdf') {
      // Menu PDFs go up in pieces (api/admin/upload.js, kind:'pdf'): her PDFs
      // are 3–4 MB, over what one request can carry.
      var cur = h('a', { href: val ? '/' + val : '#', target: '_blank', rel: 'noopener', text: val ? 'Open the current PDF' : 'No PDF yet' });
      var pdfIn = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: 'display:none' });
      var pdfBtn = h('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: val ? 'Upload a new PDF' : 'Upload the PDF', onclick: function () { pdfIn.click(); } });
      pdfIn.addEventListener('change', function () {
        var file = pdfIn.files && pdfIn.files[0]; if (!file) return;
        if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast('Please choose a PDF file.', 'err'); return; }
        if (file.size > 12 * 1024 * 1024) { toast('Please choose a PDF under 12 MB.', 'err'); return; }
        pdfBtn.disabled = true; pdfBtn.textContent = 'Uploading…';
        var reader = new FileReader();
        reader.onload = function () {
          var b64 = String(reader.result).split(',')[1] || '';
          var PIECE = 3 * 1024 * 1024, total = Math.max(1, Math.ceil(b64.length / PIECE));
          var id = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(8)), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
          var send = function (i) {
            pdfBtn.textContent = total > 1 ? 'Uploading… ' + Math.round(i / total * 100) + '%' : 'Uploading…';
            return api('upload', { method: 'POST', csrf: true, body: { kind: 'pdf', id: id, index: i, total: total, chunk: b64.slice(i * PIECE, (i + 1) * PIECE), filename: file.name } }).then(function (r) {
              if (r.status !== 200 || !r.body.ok) throw new Error((r.body && r.body.error) || 'Upload failed.');
              return i + 1 < total ? send(i + 1) : r.body;
            });
          };
          send(0).then(function (b) {
            cur.href = '/' + b.path; cur.textContent = 'Open the uploaded PDF';
            markDirty(f.key, b.path); toast('Menu uploaded — remember to Save.', 'ok');
          }).catch(function (e) { toast(e.message || 'Upload failed.', 'err'); })
            .finally(function () { pdfBtn.disabled = false; pdfBtn.textContent = 'Upload a new PDF'; });
        };
        reader.readAsDataURL(file);
      });
      return fieldWrap(f, h('div', { class: 'thumb' }, [cur, pdfBtn, pdfIn]));
    }
    if (f.type === 'month') {
      var mi = h('input', { id: 'f-' + f.key, type: 'month', oninput: function () { markDirty(f.key, mi.value); } });
      mi.value = val || '';
      return fieldWrap(f, mi);
    }
    // text / tel / email / url
    var input = h('input', { id: 'f-' + f.key, type: (f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : f.type === 'tel' ? 'tel' : f.type === 'date' ? 'date' : 'text'), maxlength: f.maxlength || 300, oninput: function () { markDirty(f.key, input.value); } });
    input.value = val == null ? '' : val;
    return fieldWrap(f, input);
  }

  function saveGroup(group, btn) {
    var patch = {};
    group.fields.forEach(function (f) { if (state.dirty[f.key]) patch[f.key] = state.content[f.key]; });
    if (!Object.keys(patch).length) { toast('Nothing to save.', ''); return; }
    btn.disabled = true; btn.textContent = 'Saving…';
    clearFieldErrors();
    api('content', { method: 'POST', csrf: true, body: { content: patch } }).then(function (r) {
      if (r.status === 200 && r.body.ok) {
        state.content = Object.assign(state.content, r.body.content); state.base = JSON.parse(JSON.stringify(state.content)); state.dirty = {};
        // Show what was stored: hours typed "12pm-4pm" come back as "12:00-16:00",
        // so a reading she did not mean is visible in the field at once.
        group.fields.forEach(function (f) {
          if (!(f.key in patch) || f.type !== 'hours') return;
          var el = document.getElementById('f-' + f.key);
          if (el) el.value = state.content[f.key] == null ? '' : state.content[f.key];
        });
        refreshDirty();
        var live = state.store === 'github';
        toast(live ? 'Saved! Your site is updating (about a minute).' : 'Saved!', 'ok');
      } else {
        var msg = (r.body && r.body.error) || 'Could not save.';
        if (r.body && r.body.field) showFieldError(r.body.field, msg);
        toast(msg, 'err', true);
      }
    }).catch(function () { toast('Network error while saving.', 'err'); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Save changes'; });
  }

  /* ---------- reservations (day/week views, floor plan, seating, import) ---------- */
  var resView = 'week';

  function fmtDay(iso) {
    if (!iso || iso === 'unknown') return 'No date';
    var p = iso.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' });
  }

  function modal(title, bodyEl) {
    var back = h('div', { class: 'modal-back', onclick: function (e) { if (e.target === back) close(); } }, []);
    function close() { back.remove(); }
    var box = h('div', { class: 'modal-box' }, [
      h('div', { class: 'modal-head' }, [h('h3', { text: title }), h('button', { class: 'modal-x', text: '×', onclick: close })]),
      bodyEl
    ]);
    back.appendChild(box);
    document.body.appendChild(back);
    return { close: close };
  }

  /* ---------- pause online reservations ----------
     For the nights when the kitchen is buried. Stops NEW table requests on the
     Reserve page for a set time, then lifts itself — nothing to remember to
     switch back on. Bookings already taken are untouched, and pasta-shop
     pickups and classes keep running. */

  // The restaurant's clock, not the laptop's.
  function edmClock(iso) {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Edmonton', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
    } catch (e) { return ''; }
  }

  var pauseOptions = [];

  function renderPauseCard(main) {
    var card = h('div', { class: 'card' }, [h('p', { class: 'help', text: 'Checking…' })]);
    main.appendChild(card);
    api('reservations?pause=1').then(function (r) {
      if (r.status !== 200 || !r.body || !r.body.ok) { card.remove(); return; }
      if (r.body.options && r.body.options.length) pauseOptions = r.body.options;
      drawPause(card, r.body.pause || { paused: false }, pauseOptions);
    }).catch(function () {
      // The pause control is a convenience; it must never take the page with it.
      card.remove();
    });
  }

  function drawPause(card, st, options) {
    card.innerHTML = '';
    var row = h('div', { class: 'filter-row' }, []);
    row.setAttribute('style', 'margin-top:14px; margin-bottom:0;');

    if (st.paused) {
      card.appendChild(h('h3', { class: 'card-title', text: '⏸  Online reservations are paused' }));
      card.appendChild(h('p', {
        class: 'help',
        text: 'The Reserve page is not taking new table requests. ' +
          (st.forToday
            ? 'It reopens on its own at midnight'
            : 'It reopens on its own at ' + edmClock(st.until) +
              ' — about ' + st.minutesLeft + ' more minute' + (st.minutesLeft === 1 ? '' : 's')) +
          '. Bookings already in your book are not affected, and pasta classes and pasta-shop pickups are still running.'
      }));
      row.appendChild(h('button', { class: 'btn btn--sm', text: 'Resume now', onclick: function () { sendPause(card, { action: 'resume' }, 'Online reservations are open again.', st); } }));
      card.appendChild(row);
      var more = h('div', { class: 'filter-row' }, []);
      more.setAttribute('style', 'margin-top:10px; margin-bottom:0;');
      more.appendChild(h('span', { class: 'help', text: 'Or reset the timer:' }));
      options.forEach(function (o) {
        more.appendChild(h('button', {
          class: 'btn btn--sm btn--ghost', text: o.label,
          onclick: function () { sendPause(card, { action: 'pause', minutes: o.minutes }, o.minutes === 'today' ? 'Paused until midnight.' : 'Paused for ' + o.label + '.', st); }
        }));
      });
      card.appendChild(more);
      return;
    }

    card.appendChild(h('h3', { class: 'card-title', text: 'Online reservations are open' }));
    card.appendChild(h('p', {
      class: 'help',
      text: 'Pause the Reserve page when the kitchen needs a breather. Guests see a note asking them to call instead, and it starts taking bookings again by itself — you do not have to remember to switch it back on.'
    }));
    options.forEach(function (o) {
      row.appendChild(h('button', {
        class: 'btn btn--sm btn--ghost', text: 'Pause ' + o.label,
        onclick: function () { sendPause(card, { action: 'pause', minutes: o.minutes }, 'Online reservations paused ' + (o.minutes === 'today' ? 'for the rest of today.' : 'for ' + o.label + '.'), st); }
      }));
    });
    card.appendChild(row);
  }

  function sendPause(card, body, okMsg, before) {
    before = before || { paused: false };
    card.innerHTML = '';
    card.appendChild(h('p', { class: 'help', text: 'Saving…' }));
    api('reservations', { method: 'POST', csrf: true, body: body }).then(function (r) {
      if (r.body && r.body.options && r.body.options.length) pauseOptions = r.body.options;
      if (r.status === 200 && r.body.ok) {
        toast(okMsg, 'ok');
        drawPause(card, r.body.pause || { paused: false }, pauseOptions);
      } else {
        toast((r.body && r.body.error) || 'Could not change the pause.', 'err');
        drawPause(card, before, pauseOptions);   // put the card back as it was
      }
    }).catch(function () {
      toast('Network error.', 'err');
      drawPause(card, before, pauseOptions);
    });
  }

  function renderReservations(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Reservations' }),
      h('p', { text: 'Your reservation book — today, the week ahead, the floor plan, and your history.' })
    ]));

    renderPauseCard(main);

    var tabs = h('div', { class: 'filter-row' }, []);
    var requestsBtn;
    [['today', 'Today'], ['week', 'This Week'], ['upcoming', 'All Upcoming'], ['past', 'Past'], ['requests', 'Requests'], ['__floor', 'Floor Status'], ['__reports', 'Reports'], ['__plan', 'Floor Plan'], ['__addimport', 'Add / Import']].forEach(function (t) {
      var b = h('button', { class: 'btn btn--sm ' + (resView === t[0] ? '' : 'btn--ghost'), onclick: function () { resView = t[0]; renderShell(); } }, [t[1]]);
      if (t[0] === 'requests') requestsBtn = b;
      tabs.appendChild(b);
    });
    main.appendChild(tabs);

    var wrap = h('div', {}, [h('div', { class: 'boot', text: 'Loading…' })]);
    main.appendChild(wrap);

    if (resView === '__floor') { renderFloorStatus(wrap); return; }
    if (resView === '__reports') { renderReports(wrap); return; }
    if (resView === '__plan') { renderFloorPlan(wrap); return; }
    if (resView === '__addimport') { renderAddImport(wrap); return; }

    api('reservations?view=' + resView).then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) { wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load reservations.' })); return; }
      var tablesById = {};
      (r.body.tables || []).forEach(function (t) { tablesById[t.id] = t; });

      var totals = r.body.totals || {};
      if (requestsBtn && totals.requests > 0) requestsBtn.appendChild(h('span', { class: 'req-badge', text: String(totals.requests) }));
      wrap.appendChild(h('p', { class: 'res-totals', text: (totals.upcoming || 0) + ' upcoming · ' + (totals.past || 0) + ' past · ' + (totals.requests || 0) + ' awaiting approval · ' + (totals.all || 0) + ' total' }));

      if (!r.body.days.length) {
        wrap.appendChild(h('div', { class: 'card', text: resView === 'requests' ? 'No requests waiting — larger tables (6+ guests) will appear here for your approval.' : resView === 'today' ? 'No reservations today (yet).' : resView === 'past' ? 'No past reservations on record.' : 'No reservations in this view yet.' }));
        return;
      }

      r.body.days.forEach(function (day) {
        var isToday = day.date === r.body.today;
        var head = h('div', { class: 'res-day-head' + (isToday ? ' res-day-head--today' : '') }, [
          h('strong', { text: (isToday ? 'Today — ' : '') + fmtDay(day.date) }),
          h('span', { text: day.count + ' reservation' + (day.count > 1 ? 's' : '') + ' · ' + day.covers + ' guest' + (day.covers === 1 ? '' : 's') })
        ]);
        var list = h('div', { class: 'card res-day' }, [head]);

        day.reservations.forEach(function (o) {
          var d = o.details || {};
          var table = d.table_id ? tablesById[d.table_id] : null;

          // Expandable contact/details panel under the row.
          function detailLine(label, node) {
            return h('div', { class: 'res-detail-line' }, [h('span', { class: 'res-detail-label', text: label }), node]);
          }
          var panel = h('div', { class: 'res-detail', hidden: '' }, [
            detailLine('Phone', o.phone ? h('a', { href: 'tel:' + o.phone, text: o.phone }) : h('span', { text: '—' })),
            detailLine('Email', o.email ? h('a', { href: 'mailto:' + o.email, text: o.email }) : h('span', { text: '—' })),
            detailLine('Party', h('span', { text: d.party_size || '—' })),
            d.allergies ? detailLine('Dietary', h('span', { text: d.allergies })) : null,
            d.notes ? detailLine('Notes', h('span', { text: d.notes })) : null,
            table ? detailLine('Table', h('span', { text: table.name + ' (' + table.seats + ' seats)' + (d.wix_table && d.wix_table.indexOf('+') > -1 ? ' · joined as ' + d.wix_table : '') })) : (d.wix_table ? detailLine('Wix table', h('span', { text: d.wix_table })) : null),
            d.rescheduled_from ? detailLine('Moved from', h('span', { text: d.rescheduled_from })) : null,
            detailLine('Source', h('span', { text: d.source === 'wix' ? 'Imported from Wix' : d.source === 'staff' ? 'Added by staff (phone)' : 'Website booking' })),
            o.created_at ? detailLine('Booked', h('span', { text: when(o.created_at) })) : null
          ]);
          var caret = h('button', { class: 'btn btn--sm btn--ghost res-caret', text: '▾', title: 'Show contact details', onclick: function () {
            var isHidden = panel.hasAttribute('hidden');
            if (isHidden) { panel.removeAttribute('hidden'); caret.textContent = '▴'; }
            else { panel.setAttribute('hidden', ''); caret.textContent = '▾'; }
          } });

          var inactive = d.cancelled || d.no_show;
          var row = h('div', { class: 'res-row' + (inactive ? ' res-row--cancelled' : '') }, [
            h('span', { class: 'res-time', text: d.reservation_time || '—' }),
            h('span', { class: 'res-name' }, [
              h('strong', { text: o.name || 'Unknown' }),
              d.source === 'wix' ? h('span', { class: 'chip', text: 'Wix', style: 'margin-left:8px' }) : null,
              d.source === 'staff' ? h('span', { class: 'chip', text: 'Phone', style: 'margin-left:8px' }) : null
            ]),
            h('span', { class: 'res-party', text: d.party_size || '' }),
            d.cancelled
              ? h('span', { class: 'chip chip--err', text: d.cancelled_by === 'guest' ? 'Cancelled by guest' : 'Cancelled' })
              : d.no_show
              ? h('span', { class: 'chip chip--err', text: 'No-show' })
              : d.approval_status === 'pending'
                ? h('span', { class: 'res-approve' }, [
                    h('span', { class: 'chip chip--warn', text: 'Awaiting approval' }),
                    h('button', { class: 'btn btn--sm btn--green', text: 'Approve', onclick: function () {
                      resApprove(o, 'approve');
                    } }),
                    h('button', { class: 'btn btn--sm btn--danger', text: 'Decline', onclick: function () {
                      if (window.confirm('Decline ' + (o.name || 'this request') + '? They\'ll be emailed and invited to call.')) resApprove(o, 'decline');
                    } })
                  ])
                : h('button', { class: 'btn btn--sm ' + (table ? 'btn--ghost' : 'btn--green'), text: table ? '🪑 ' + table.name : 'Seat', onclick: function () { openSeatPicker(o, r.body.tables, tablesById, day); } }),
            caret,
            inactive ? null : h('span', { class: 'res-more' }, [
              h('button', { class: 'btn btn--sm btn--ghost', text: '⋯', onclick: function () { openResActions(o); } })
            ])
          ]);
          list.appendChild(row);
          list.appendChild(panel);
        });
        wrap.appendChild(list);
      });
    }).catch(function () { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'notice', text: 'Could not load reservations.' })); });
  }

  function resApprove(o, action) {
    api('reservations', { method: 'POST', csrf: true, body: { action: action, id: o.id } }).then(function (r) {
      if (r.status === 200 && r.body.ok) { toast(r.body.emailed || 'Done.', 'ok'); renderShell(); }
      else toast((r.body && r.body.error) || 'Could not update.', 'err');
    }).catch(function () { toast('Network error.', 'err'); });
  }

  function resAction(id, action, extra, done) {
    api('orders', { method: 'POST', csrf: true, body: Object.assign({ id: id, action: action }, extra || {}) }).then(function (r) {
      if (r.status === 200 && r.body.ok) { toast(r.body.emailed || 'Updated.', 'ok'); renderShell(); }
      else toast((r.body && r.body.error) || 'Could not update.', 'err');
      if (done) done();
    }).catch(function () { toast('Network error.', 'err'); if (done) done(); });
  }

  function openResActions(o) {
    var d = o.details || {};
    var body = h('div', {}, [
      h('button', { class: 'btn btn--full btn--ghost', text: 'Reschedule…', onclick: function () {
        var nd = window.prompt('New date (the guest will be emailed):', d.reservation_date || '');
        if (nd == null || !nd.trim()) return;
        m.close(); resAction(o.id, 'reschedule', { new_date: nd.trim() });
      } }),
      h('button', { class: 'btn btn--full btn--ghost', style: 'margin-top:10px', text: 'Mark no-show', onclick: function () {
        if (!window.confirm('Mark ' + (o.name || 'this guest') + ' as a no-show? This frees the seat and is kept on their record. No email is sent.')) return;
        m.close(); resAction(o.id, 'no_show');
      } }),
      h('button', { class: 'btn btn--full btn--danger', style: 'margin-top:10px', text: 'Cancel this reservation', onclick: function () {
        if (!window.confirm('Cancel ' + (o.name || 'this reservation') + (o.email ? ' and email the guest?' : '?'))) return;
        m.close(); resAction(o.id, 'cancel');
      } })
    ]);
    var m = modal((o.name || 'Reservation') + (d.reservation_time ? ' · ' + d.reservation_time : ''), body);
  }

  // Pick a table for a reservation — shows seats and today's occupancy.
  function openSeatPicker(o, tableList, tablesById, day) {
    if (!tableList || !tableList.length) {
      toast('No tables yet — set up your floor plan first.', 'err');
      resView = '__plan'; renderShell(); return;
    }
    var d = o.details || {};
    // table_id → names seated that day
    var seatedBy = {};
    (day && day.reservations || []).forEach(function (r2) {
      var d2 = r2.details || {};
      if (d2.table_id && !d2.cancelled && r2.id !== o.id) {
        (seatedBy[d2.table_id] = seatedBy[d2.table_id] || []).push((r2.name || '?') + (d2.reservation_time ? ' ' + d2.reservation_time : ''));
      }
    });
    var body = h('div', {}, []);
    tableList.forEach(function (t) {
      var busy = seatedBy[t.id] || [];
      body.appendChild(h('button', { class: 'seat-opt' + (d.table_id === t.id ? ' seat-opt--current' : ''), onclick: function () { assign(t.id, false); } }, [
        h('strong', { text: t.name }),
        h('span', { text: t.seats + ' seats' + (busy.length ? ' · also: ' + busy.join(', ') : '') })
      ]));
    });
    if (d.table_id) {
      body.appendChild(h('button', { class: 'btn btn--full btn--ghost', style: 'margin-top:10px', text: 'Unseat (remove table)', onclick: function () { assign(null, true); } }));
    }
    var m = modal('Seat ' + (o.name || 'guest') + (d.party_size ? ' · ' + d.party_size : ''), body);
    function assign(tableId, force) {
      api('reservations', { method: 'POST', csrf: true, body: { action: 'assign', id: o.id, table_id: tableId, force: !!force } }).then(function (r) {
        if (r.status === 409 && r.body.needsForce) {
          if (window.confirm(r.body.warning + '\n\nSeat here anyway?')) assign(tableId, true);
          return;
        }
        if (r.status === 200 && r.body.ok) { m.close(); toast(tableId ? 'Seated.' : 'Unseated.', 'ok'); renderShell(); }
        else toast((r.body && r.body.error) || 'Could not seat.', 'err');
      }).catch(function () { toast('Network error.', 'err'); });
    }
  }

  /* ---- reports: covers, no-shows, turns, class fill ---- */
  function renderReports(wrap) {
    api('reservations?sub=reports').then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) { wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load reports.' })); return; }
      var b = r.body;
      function stat(label, value, sub) { return h('div', { class: 'floorstat' }, [h('strong', { text: String(value) }), h('span', { text: label }), sub ? h('em', { class: 'floorstat__sub', text: sub }) : null]); }

      wrap.appendChild(h('h3', { class: 'card-title', text: 'Covers' }));
      wrap.appendChild(h('div', { class: 'floorstats' }, [
        stat('covers today', b.covers.today, b.covers.resToday + ' booking' + (b.covers.resToday === 1 ? '' : 's')),
        stat('covers this week', b.covers.week, b.covers.resWeek + ' booking' + (b.covers.resWeek === 1 ? '' : 's')),
        stat('seated now', b.floor.coversNow, b.floor.occupied + ' table' + (b.floor.occupied === 1 ? '' : 's'))
      ]));

      wrap.appendChild(h('h3', { class: 'card-title', style: 'margin-top:18px', text: 'Service' }));
      wrap.appendChild(h('div', { class: 'floorstats' }, [
        stat('no-show rate', b.noShow.ratePct + '%', b.noShow.count + ' of ' + b.noShow.of + ' · 30 days'),
        stat('turns today', b.floor.turnsToday, 'tables cleared'),
        stat('avg turn', b.floor.avgTurnMin == null ? '–' : b.floor.avgTurnMin + ' min', 'time at table'),
        stat('free now', b.floor.free, 'of ' + (b.floor.free + b.floor.occupied) + ' tables')
      ]));

      if (b.classFill && b.classFill.length) {
        wrap.appendChild(h('h3', { class: 'card-title', style: 'margin-top:18px', text: 'Sunday class fill' }));
        var card = h('div', { class: 'card' }, []);
        b.classFill.forEach(function (c) {
          var pct = c.max ? Math.min(100, Math.round(c.booked / c.max * 100)) : 0;
          card.appendChild(h('div', { class: 'fillrow' }, [
            h('span', { class: 'fillrow__label', text: c.label }),
            h('div', { class: 'fillbar' }, [h('div', { class: 'fillbar__in' + (c.full ? ' fillbar__in--full' : ''), style: 'width:' + pct + '%' })]),
            h('span', { class: 'fillrow__n', text: c.booked + '/' + c.max + (c.closed ? ' · closed' : c.full ? ' · full' : '') })
          ]));
        });
        wrap.appendChild(card);
      }
    }).catch(function () { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'notice', text: 'Could not load reports.' })); });
  }

  /* ---- floor status: live seat / clear + room metric ---- */
  function renderFloorStatus(wrap) {
    api('reservations?sub=tables').then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) { wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load the floor.' })); return; }
      var tbls = r.body.tables || [];
      var s = r.body.summary || {};

      if (!tbls.length) {
        wrap.appendChild(h('div', { class: 'notice', text: 'No tables yet — add them in the Floor Plan tab, then seat and clear them here during service.' }));
        return;
      }

      // Live room metric.
      function stat(label, value) { return h('div', { class: 'floorstat' }, [h('strong', { text: String(value) }), h('span', { text: label })]); }
      wrap.appendChild(h('div', { class: 'floorstats' }, [
        stat('free', s.free == null ? '–' : s.free),
        stat('occupied', s.occupied == null ? '–' : s.occupied),
        stat('covers now', s.coversNow == null ? '–' : s.coversNow),
        stat('turns today', s.turnsToday == null ? '–' : s.turnsToday),
        stat('avg turn', s.avgTurnMin == null ? '–' : s.avgTurnMin + ' min')
      ]));

      function since(iso) {
        try { var m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m + ' min'; } catch (e) { return ''; }
      }
      function act(id, action, extra, done) {
        api('reservations?sub=tables', { method: 'POST', csrf: true, body: Object.assign({ action: action, id: id }, extra || {}) }).then(function (rr) {
          if (rr.status === 200 && rr.body.ok) { renderShell(); }
          else { toast((rr.body && rr.body.error) || 'Could not update.', 'err'); if (done) done(); }
        }).catch(function () { toast('Network error.', 'err'); if (done) done(); });
      }

      var grid = h('div', { class: 'floorgrid' }, []);
      tbls.forEach(function (t) {
        var occ = t.status === 'occupied';
        var tile = h('div', { class: 'tabletile ' + (occ ? 'tabletile--occ' : 'tabletile--free') }, [
          h('div', { class: 'tabletile__name', text: t.name }),
          h('div', { class: 'tabletile__meta', text: t.seats + ' seats' + (occ && t.occupied_party ? ' · ' + t.occupied_party + ' seated' : '') }),
          occ ? h('div', { class: 'tabletile__since', text: t.occupied_at ? 'for ' + since(t.occupied_at) : 'occupied' }) : null,
          occ
            ? h('button', { class: 'btn btn--sm btn--green', text: 'Clear table', onclick: function (e) { e.stopPropagation(); this.disabled = true; act(t.id, 'clear'); } })
            : h('button', { class: 'btn btn--sm', text: 'Seat', onclick: function (e) {
                e.stopPropagation();
                var p = window.prompt('How many guests at ' + t.name + '? (optional)', String(t.seats));
                if (p === null) return;
                act(t.id, 'occupy', { party: p });
              } })
        ]);
        grid.appendChild(tile);
      });
      wrap.appendChild(grid);
      wrap.appendChild(h('p', { class: 'res-totals', text: 'Tap Seat when guests sit down, Clear when they leave — the counts above update live, and each turn is timed for your records.' }));
    }).catch(function () { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'notice', text: 'Could not load the floor.' })); });
  }

  /* ---- floor plan editor ---- */
  function renderFloorPlan(wrap) {
    api('reservations?sub=tables').then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) { wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load the floor plan.' })); return; }
      var tbls = r.body.tables || [];

      var bar = h('div', { class: 'filter-row' }, [
        h('button', { class: 'btn btn--sm', text: '+ Add table', onclick: function () {
          var name = window.prompt('Table name (e.g. T1, Window, Patio 2):', 'T' + (tbls.length + 1));
          if (name == null || !name.trim()) return;
          var seats = parseInt(window.prompt('How many seats?', '2') || '', 10);
          api('reservations?sub=tables', { method: 'POST', csrf: true, body: { action: 'create', table: { name: name.trim(), seats: Number.isFinite(seats) ? seats : 2, x: 20 + Math.random() * 60, y: 20 + Math.random() * 60 } } }).then(function (rr) {
            if (rr.status === 200 && rr.body.ok) { toast('Table added — drag it into place.', 'ok'); renderShell(); }
            else toast((rr.body && rr.body.error) || 'Could not add.', 'err');
          });
        } }),
        h('span', { class: 'res-totals', text: 'Drag tables into place · tap a table to edit or remove it' })
      ]);
      wrap.appendChild(bar);

      var svgNS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 62');
      svg.setAttribute('class', 'floor');
      var floor = h('div', { class: 'card floor-wrap' }, [svg]);
      wrap.appendChild(floor);

      function pctFromEvent(e) {
        var rect = svg.getBoundingClientRect();
        var cx = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
        var cy = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
        return { x: Math.min(96, Math.max(4, cx / rect.width * 100)), y: Math.min(58, Math.max(4, cy / rect.height * 62)) };
      }

      tbls.forEach(function (t) {
        var g = document.createElementNS(svgNS, 'g');
        g.setAttribute('class', 'floor-table');
        var shapeEl;
        if (t.shape === 'square' || t.shape === 'booth') {
          shapeEl = document.createElementNS(svgNS, 'rect');
          var w = t.shape === 'booth' ? 11 : 8;
          shapeEl.setAttribute('width', w); shapeEl.setAttribute('height', 8);
          shapeEl.setAttribute('x', -w / 2); shapeEl.setAttribute('y', -4);
          shapeEl.setAttribute('rx', 1.4);
        } else {
          shapeEl = document.createElementNS(svgNS, 'circle');
          shapeEl.setAttribute('r', 4.6);
        }
        var label = document.createElementNS(svgNS, 'text');
        label.setAttribute('y', 0.6); label.setAttribute('class', 'floor-name');
        label.textContent = t.name;
        var seats = document.createElementNS(svgNS, 'text');
        seats.setAttribute('y', 3.4); seats.setAttribute('class', 'floor-seats');
        seats.textContent = t.seats + ' pp';
        g.appendChild(shapeEl); g.appendChild(label); g.appendChild(seats);
        function place() { g.setAttribute('transform', 'translate(' + t.x + ',' + (t.y * 0.62) + ')'); }
        place();

        var moved = false;
        function onMove(e) {
          moved = true;
          var p = pctFromEvent(e);
          t.x = p.x; t.y = p.y / 0.62; place(); // store y as 0-100, render into the 0-62 viewBox
          e.preventDefault();
        }
        function onUp() {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          if (moved) {
            api('reservations?sub=tables', { method: 'POST', csrf: true, body: { action: 'update', id: t.id, table: { x: t.x, y: t.y } } });
          } else {
            editTable(t);
          }
        }
        g.addEventListener('pointerdown', function (e) {
          moved = false;
          document.addEventListener('pointermove', onMove);
          document.addEventListener('pointerup', onUp);
          e.preventDefault();
        });
        svg.appendChild(g);
      });

      function editTable(t) {
        var nameIn = h('input', { value: t.name });
        var seatsIn = h('input', { type: 'number', min: 1, max: 30, value: t.seats });
        var shapeSel = h('select', {}, ['round', 'square', 'booth'].map(function (s) {
          var o = h('option', { value: s, text: s.charAt(0).toUpperCase() + s.slice(1) }); if (t.shape === s) o.selected = true; return o;
        }));
        var body = h('div', {}, [
          h('div', { class: 'field' }, [h('label', { text: 'Name' }), nameIn]),
          h('div', { class: 'field-row' }, [
            h('div', { class: 'field' }, [h('label', { text: 'Seats' }), seatsIn]),
            h('div', { class: 'field' }, [h('label', { text: 'Shape' }), shapeSel])
          ]),
          h('button', { class: 'btn btn--full', text: 'Save table', onclick: function () {
            api('reservations?sub=tables', { method: 'POST', csrf: true, body: { action: 'update', id: t.id, table: { name: nameIn.value, seats: seatsIn.value, shape: shapeSel.value } } }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) { m.close(); toast('Saved.', 'ok'); renderShell(); }
              else toast((rr.body && rr.body.error) || 'Could not save.', 'err');
            });
          } }),
          h('button', { class: 'btn btn--full btn--danger', style: 'margin-top:10px', text: 'Remove this table', onclick: function () {
            if (!window.confirm('Remove ' + t.name + ' from the floor plan?')) return;
            api('reservations?sub=tables', { method: 'POST', csrf: true, body: { action: 'remove', id: t.id } }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) { m.close(); toast('Removed.', 'ok'); renderShell(); }
              else toast((rr.body && rr.body.error) || 'Could not remove.', 'err');
            });
          } })
        ]);
        var m = modal('Edit ' + t.name, body);
      }

      if (!tbls.length) {
        wrap.appendChild(h('div', { class: 'notice', text: 'No tables yet — tap "+ Add table" to lay out your dining room. Tables you add here become seating options for every reservation.' }));
      }
    });
  }

  /* ---- add / import ---- */
  function renderAddImport(wrap) {
    wrap.innerHTML = '';
    // Manual (phone) booking
    var nameIn = h('input', { placeholder: 'Guest name' });
    var phoneIn = h('input', { type: 'tel', placeholder: '(825) …' });
    var emailIn = h('input', { type: 'email', placeholder: 'guest@email.com (optional)' });
    var dateIn = h('input', { type: 'date' });
    var timeIn = h('input', { placeholder: 'e.g. 7:00 PM' });
    var partyIn = h('input', { type: 'number', min: 1, max: 30, placeholder: '2' });
    var notesIn = h('input', { placeholder: 'Birthday, window seat… (optional)' });
    wrap.appendChild(h('div', { class: 'card' }, [
      h('h3', { class: 'card-title', text: 'Add a reservation (phone / walk-in)' }),
      h('div', { class: 'field-row' }, [
        h('div', { class: 'field' }, [h('label', { text: 'Name' }), nameIn]),
        h('div', { class: 'field' }, [h('label', { text: 'Phone' }), phoneIn])
      ]),
      h('div', { class: 'field' }, [h('label', { text: 'Email' }), emailIn]),
      h('div', { class: 'field-row' }, [
        h('div', { class: 'field' }, [h('label', { text: 'Date' }), dateIn]),
        h('div', { class: 'field' }, [h('label', { text: 'Time' }), timeIn]),
        h('div', { class: 'field' }, [h('label', { text: 'Guests' }), partyIn])
      ]),
      h('div', { class: 'field' }, [h('label', { text: 'Notes' }), notesIn]),
      h('button', { class: 'btn', text: 'Add reservation', onclick: function () {
        api('reservations', { method: 'POST', csrf: true, body: { action: 'add', reservation: {
          name: nameIn.value, phone: phoneIn.value, email: emailIn.value,
          date: dateIn.value, time: timeIn.value, party: partyIn.value ? partyIn.value + ' guests' : '', notes: notesIn.value
        } } }).then(function (r) {
          if (r.status === 200 && r.body.ok) { toast('Reservation added.', 'ok'); resView = 'upcoming'; renderShell(); }
          else toast((r.body && r.body.error) || 'Could not add.', 'err');
        });
      } })
    ]));

    // Wix CSV import
    var csvIn = h('textarea', { style: 'min-height:140px; font-family:monospace; font-size:0.8rem;', placeholder: 'Paste the CSV here, including the header row…' });
    var importBtn = h('button', { class: 'btn', text: 'Import reservations', onclick: function () {
      if (!csvIn.value.trim()) { toast('Paste the CSV first.', 'err'); return; }
      importBtn.disabled = true; importBtn.textContent = 'Importing…';
      api('reservations', { method: 'POST', csrf: true, body: { action: 'import', csv: csvIn.value } }).then(function (r) {
        if (r.status === 200 && r.body.ok) {
          var extra = [];
          if (r.body.tooOld) extra.push(r.body.tooOld + ' before August skipped');
          if (r.body.skipped) extra.push(r.body.skipped + ' unreadable skipped');
          toast('Imported ' + r.body.imported + ' reservation' + (r.body.imported === 1 ? '' : 's') + (extra.length ? ' (' + extra.join(', ') + ')' : ''), 'ok');
          if (r.body.errors && r.body.errors.length) window.alert('Some rows were skipped:\n\n' + r.body.errors.join('\n'));
          csvIn.value = ''; resView = 'upcoming'; renderShell();
        } else toast((r.body && r.body.error) || 'Import failed.', 'err');
      }).finally(function () { importBtn.disabled = false; importBtn.textContent = 'Import reservations'; });
    } });
    wrap.appendChild(h('div', { class: 'card' }, [
      h('h3', { class: 'card-title', text: 'Import from Wix' }),
      h('p', { class: 'help', text: 'In Wix: Table Reservations → export/download as CSV, open it, copy everything, and paste it below. Guests are NOT emailed — this is a quiet migration.' }),
      h('div', { class: 'field' }, [csvIn]),
      importBtn
    ]));
  }

  /* ---------- contacts (every guest, deduplicated) ---------- */
  /* ---------- Analytics (the site's own counts — lib/analytics.js) ---------- */
  var analyticsDays = 30;
  function renderAnalytics(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Analytics' }),
      h('p', { text: 'Who is visiting the website, what they look at, and which gift cards they click. Counted by the site itself — no cookies, and nobody is tracked from one day to the next.' })
    ]));
    var row = h('div', { class: 'filter-row' }, []);
    [7, 30, 90].forEach(function (d) {
      row.appendChild(h('button', {
        class: 'btn btn--sm' + (d === analyticsDays ? '' : ' btn--ghost'), text: 'Last ' + d + ' days',
        'aria-pressed': d === analyticsDays ? 'true' : 'false',
        onclick: function () { analyticsDays = d; renderShell(); }
      }));
    });
    main.appendChild(row);
    var wrap = h('div', {}, [h('div', { class: 'boot', text: 'Loading…' })]);
    main.appendChild(wrap);

    api('orders?sub=analytics&days=' + analyticsDays).then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200) { wrap.appendChild(h('div', { class: 'card', text: (r.body && r.body.error) || 'Could not load analytics.' })); return; }
      drawAnalytics(wrap, r.body);
    }).catch(function () { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'card', text: 'Could not load analytics.' })); });
  }

  function niceDay(iso, opts) {
    var p = String(iso).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-CA', opts || { month: 'short', day: 'numeric' });
  }
  function change(now, before) {
    if (!before) return now ? 'new this period' : '';
    var d = Math.round(((now - before) / before) * 100);
    return (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '') + Math.abs(d) + '% vs the previous ' + analyticsDays + ' days';
  }
  function tile(label, value, sub) {
    return h('div', { class: 'an-tile' }, [
      h('div', { class: 'an-tile__label', text: label }),
      h('div', { class: 'an-tile__value', text: String(value) }),
      sub ? h('div', { class: 'an-tile__sub', text: sub }) : null
    ]);
  }
  function table(head, rows) {
    var t = h('table', { class: 'an-table' }, []);
    t.appendChild(h('thead', {}, [h('tr', {}, head.map(function (c, i) { return h('th', { text: c, class: i ? 'num' : '' }); }))]));
    var tb = h('tbody', {}, []);
    rows.forEach(function (r) { tb.appendChild(h('tr', {}, r.map(function (c, i) { return h('td', { text: String(c), class: i ? 'num' : '' }); }))); });
    t.appendChild(tb);
    return t;
  }
  function section(title, help, body) {
    return h('div', { class: 'card an-card' }, [h('h3', { class: 'card-title', text: title }), help ? h('p', { class: 'help', text: help }) : null, body]);
  }

  // Daily visitors: one series, so no legend — the title names it. Each bar
  // carries its own hover/focus tooltip; the exact numbers are in the table below.
  function dailyChart(daily) {
    var max = Math.max.apply(null, daily.map(function (d) { return d.visitors; }).concat([1]));
    var chart = h('div', { class: 'an-chart', role: 'img', 'aria-label': 'Visitors per day' }, []);
    var tip = h('div', { class: 'an-tip', hidden: true }, []);
    daily.forEach(function (d) {
      var label = niceDay(d.day, { weekday: 'short', month: 'short', day: 'numeric' }) + ': ' + d.visitors + ' visitor' + (d.visitors === 1 ? '' : 's') + ', ' + d.views + ' page view' + (d.views === 1 ? '' : 's');
      var col = h('div', { class: 'an-col', tabindex: '0', 'aria-label': label }, [
        h('div', { class: 'an-bar' + (d.visitors ? '' : ' an-bar--zero'), style: 'height:' + (d.visitors ? Math.max(3, Math.round((d.visitors / max) * 100)) : 0) + '%' })
      ]);
      function show() { tip.textContent = label; tip.hidden = false; tip.style.left = (col.offsetLeft + col.offsetWidth / 2) + 'px'; }
      function hide() { tip.hidden = true; }
      col.addEventListener('mouseenter', show); col.addEventListener('focus', show);
      col.addEventListener('mouseleave', hide); col.addEventListener('blur', hide);
      chart.appendChild(col);
    });
    var axis = h('div', { class: 'an-axis' }, [
      h('span', { text: niceDay(daily[0].day) }),
      h('span', { text: 'peak ' + max + ' visitors / day' }),
      h('span', { text: niceDay(daily[daily.length - 1].day) })
    ]);
    return h('div', { class: 'an-chart-wrap' }, [tip, chart, axis]);
  }

  function drawAnalytics(wrap, a) {
    if (a.countingSince) {
      wrap.appendChild(h('p', { class: 'res-totals', text: 'Counting since ' + niceDay(a.countingSince, { month: 'long', day: 'numeric', year: 'numeric' }) + '. Showing ' + niceDay(a.range.since) + ' – ' + niceDay(a.range.until) + '.' }));
    } else {
      wrap.appendChild(h('div', { class: 'notice', text: 'No visits counted yet. Numbers appear here as soon as people visit the website.' }));
    }

    wrap.appendChild(h('div', { class: 'an-tiles' }, [
      tile('Visitors', a.totals.visitors, change(a.totals.visitors, a.previous.visitors)),
      tile('Page views', a.totals.views, change(a.totals.views, a.previous.views)),
      tile('Gift card page visitors', a.gifts.pageVisitors, a.gifts.pageViews + ' page views'),
      tile('Clicks to buy a gift card', a.gifts.clicks, 'opened Square checkout')
    ]));

    wrap.appendChild(section('Visitors per day', 'Hover or tab onto a day for its numbers.', dailyChart(a.daily)));

    wrap.appendChild(section('Gift cards',
      '“Clicks to Square” means the guest opened the Square checkout for that card. Square has the actual sales.',
      a.gifts.cards.length
        ? table(['Gift card', 'Seen', 'Clicks to Square', 'Click rate'], a.gifts.cards.map(function (c) { return [c.title + ' (' + c.price + ')', c.views, c.clicks, c.views ? c.rate + '%' : '—']; }))
        : h('p', { class: 'help', text: 'No gift cards are on the site.' })));

    var grid = h('div', { class: 'an-grid' }, [
      section('Top pages', null, a.pages.length ? table(['Page', 'Views', 'Visitors'], a.pages.map(function (p) { return [p.label, p.views, p.visitors]; })) : h('p', { class: 'help', text: 'No page views in this period.' })),
      section('Where visitors come from', '“Direct” means they typed the address, used a bookmark, or the app they came from didn’t say.',
        a.sources.length ? table(['Source', 'Visitors'], a.sources.map(function (s) { return [s.source, s.visitors]; })) : h('p', { class: 'help', text: 'Nothing yet.' })),
      section('Devices', null, a.devices.length ? table(['Device', 'Visitors', 'Share'], a.devices.map(function (d) { return [d.device, d.visitors, d.share + '%']; })) : h('p', { class: 'help', text: 'Nothing yet.' }))
    ]);
    wrap.appendChild(grid);

    wrap.appendChild(h('details', { class: 'an-raw' }, [
      h('summary', { text: 'Daily numbers as a table' }),
      table(['Day', 'Visitors', 'Page views'], a.daily.slice().reverse().map(function (d) { return [niceDay(d.day, { weekday: 'short', month: 'short', day: 'numeric' }), d.visitors, d.views]; }))
    ]));
  }

  function renderContacts(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Contacts' }),
      h('p', { text: 'Everyone who has booked a table, ordered, taken a class, or reached out — one entry per person.' })
    ]));

    var search = h('input', { type: 'search', placeholder: 'Search by name, email or phone…', class: 'contact-search' });
    main.appendChild(h('div', { class: 'field' }, [search]));

    var wrap = h('div', {}, [h('div', { class: 'boot', text: 'Loading…' })]);
    main.appendChild(wrap);

    var TYPE_WORD = { reservation: 'reservation', order: 'order', class: 'class', contact: 'inquiry', wholesale: 'wholesale' };
    function label(type, n) {
      var w = TYPE_WORD[type] || type;
      if (n > 1) w = w === 'class' ? 'classes' : w === 'inquiry' ? 'inquiries' : w + 's';
      return n + ' ' + w;
    }
    function niceDate(iso) {
      try { var p = String(iso).slice(0, 10).split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); return d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }); }
      catch (e) { return ''; }
    }
    // Prefer the actual visit: an upcoming booking, else the last time they came in.
    function visitLabel(c) {
      if (c.next_visit) return { text: 'next visit: ' + niceDate(c.next_visit), cls: ' contact-next' };
      if (c.last_visit) return { text: 'last visit: ' + niceDate(c.last_visit), cls: '' };
      return { text: 'last contact: ' + niceDate(c.last_seen), cls: '' };
    }

    var all = [];
    function draw() {
      wrap.innerHTML = '';
      var q = search.value.trim().toLowerCase();
      var list = !q ? all : all.filter(function (c) {
        return [c.name, c.email, c.phone].some(function (v) { return v && String(v).toLowerCase().indexOf(q) > -1; });
      });
      wrap.appendChild(h('p', { class: 'res-totals', text: list.length + ' contact' + (list.length === 1 ? '' : 's') + (q ? ' matching "' + q + '"' : '') }));
      if (!list.length) { wrap.appendChild(h('div', { class: 'card', text: q ? 'No contacts match that search.' : 'No contacts yet.' })); return; }
      var card = h('div', { class: 'card res-day' }, []);
      list.slice(0, 400).forEach(function (c) {
        var chips = Object.keys(c.counts).map(function (t) { return h('span', { class: 'chip chip--type', text: label(t, c.counts[t]) }); });
        if (c.spend_cents > 0) chips.push(h('span', { class: 'chip chip--ok', text: '$' + (c.spend_cents / 100).toFixed(2) + ' paid' }));
        card.appendChild(h('div', { class: 'contact-row' }, [
          h('div', { class: 'contact-main' }, [
            h('strong', { text: c.name || 'Unknown' }),
            h('span', { class: 'contact-links' }, [
              c.phone ? h('a', { href: 'tel:' + c.phone, text: c.phone }) : null,
              c.phone && c.email ? h('span', { text: ' · ' }) : null,
              c.email ? h('a', { href: 'mailto:' + c.email, text: c.email }) : null
            ])
          ]),
          h('div', { class: 'contact-meta' }, chips.concat([
            (function () { var v = visitLabel(c); return h('span', { class: 'order-when' + v.cls, text: v.text }); })()
          ]))
        ]));
      });
      wrap.appendChild(card);
      if (list.length > 400) wrap.appendChild(h('p', { class: 'res-totals', text: 'Showing the 400 most recent — use search to narrow down.' }));
    }

    search.addEventListener('input', draw);
    api('orders?sub=contacts').then(function (r) {
      if (r.status !== 200 || !r.body.ok) { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load contacts.' })); return; }
      all = r.body.contacts || [];
      draw();
    }).catch(function () { wrap.innerHTML = ''; wrap.appendChild(h('div', { class: 'notice', text: 'Could not load contacts.' })); });
  }

  /* ---------- orders & bookings ---------- */
  var ordersFilter = 'all';
  var TYPE_LABEL = { order: 'Pasta Shop', class: 'Class', reservation: 'Reservation', wholesale: 'Wholesale', contact: 'Inquiry' };
  function money(cents) { return cents == null ? '' : '$' + (cents / 100).toFixed(2); }
  function when(iso) {
    try { var d = new Date(iso); return d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return iso || ''; }
  }

  var WD3 = { Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat' };
  var MO3 = { January: 'Jan', February: 'Feb', March: 'Mar', April: 'Apr', May: 'May', June: 'Jun', July: 'Jul', August: 'Aug', September: 'Sep', October: 'Oct', November: 'Nov', December: 'Dec' };
  // 'Sunday, September 20, 2026' -> 'Sun, Sep 20'. Unrecognised formats pass
  // through untouched rather than being silently mangled into a wrong date.
  function shortDate(s) {
    var v = String(s == null ? '' : s).trim();
    if (!v) return '';
    var m = v.match(/^(\w+), (\w+) (\d+), (\d+)$/);
    if (m && WD3[m[1]] && MO3[m[2]]) return WD3[m[1]] + ', ' + MO3[m[2]] + ' ' + m[3];
    var iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) {
      try {
        var d = new Date(+iso[1], +iso[2] - 1, +iso[3]);
        return d.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
      } catch (e) { return v; }
    }
    return v;
  }

  /* The date this submission is FOR — the class, table or pickup the guest is
     coming in on — NOT when they filled in the form. Erika runs her week off
     these cards, so the booking date is the one that belongs in the header;
     the submission timestamp is secondary. Returns null for inquiries, which
     genuinely have no date but the one they were sent. */
  function bookingDate(o) {
    var d = o.details || {};
    if (d.class_date) return 'Class: ' + shortDate(d.class_date);
    if (d.drop_in_date) return 'Drop-in: ' + shortDate(d.drop_in_date);
    if (d.reservation_date) return 'Table: ' + shortDate(d.reservation_date) + (d.reservation_time ? ', ' + d.reservation_time : '');
    if (d.fulfillment === 'delivery' && d.delivery_day) return 'Delivery: ' + shortDate(d.delivery_day) + (d.delivery_time ? ', ' + d.delivery_time : '');
    if (d.pickup_day) return 'Pickup: ' + shortDate(d.pickup_day) + (d.pickup_time ? ', ' + d.pickup_time : '');
    return null;
  }
  function statusChip(o) {
    if (o.details && o.details.cancelled) return h('span', { class: 'chip chip--err', text: 'Cancelled' });
    if (o.details && o.details.fulfilled) return h('span', { class: 'chip chip--ok', text: 'Fulfilled' });
    if (o.payment_status === 'paid') return h('span', { class: 'chip chip--ok', text: 'Paid' });
    if (o.payment_status === 'reminded') return h('span', { class: 'chip chip--warn', text: 'Reminded' });
    if (o.payment_status === 'pending') return h('span', { class: 'chip chip--warn', text: 'Unpaid' });
    return h('span', { class: 'chip', text: '—' });
  }

  /* ---------- pasta classes ---------- */
  /* One card per Sunday, so Erika can see at a glance which classes are short.
     A class below the minimum gets a "Move to 2nd choices" button: every guest
     goes to the backup date THEY picked, and anyone without a usable backup is
     emailed and asked to pick a new Sunday. Nothing is deleted, and the button
     always says exactly what it is about to do before she confirms. */
  function renderClasses(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Pasta Classes' }),
      h('p', { text: 'Every Sunday class with bookings, and how full it is. Classes below the minimum can be moved to each guest’s 2nd-choice date.' })
    ]));

    var wrap = h('div', {}, [h('div', { class: 'boot', text: 'Loading…' })]);
    main.appendChild(wrap);

    api('orders?sub=classes').then(function (r) {
      wrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) {
        wrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load classes.' }));
        return;
      }
      var min = r.body.min, max = r.body.max;
      var classes = r.body.classes || [];
      if (!classes.length) {
        wrap.appendChild(h('div', { class: 'card', text: 'No class bookings yet — they’ll appear here as guests book.' }));
        return;
      }
      wrap.appendChild(h('p', { class: 'res-totals', text: 'Minimum ' + min + ' guests to run · maximum ' + max + ' per class' }));

      classes.forEach(function (c) {
        var head = h('div', { class: 'order-top' }, [
          h('strong', { text: shortDate(c.label) }),
          h('span', { class: 'chip ' + (c.underMin ? 'chip--warn' : 'chip--ok'), text: c.booked + ' of ' + max + ' guests' }),
          c.underMin ? h('span', { class: 'chip chip--err', text: 'Under minimum — needs ' + (min - c.booked) + ' more' }) : null
        ]);

        var card = h('div', { class: 'card order-card' }, [head]);

        // Who's booked, and what backup each of them gave.
        var roster = h('div', { class: 'class-roster' }, []);
        (c.bookings || []).forEach(function (b) {
          var d = b.details || {};
          var second = d.class_date_2 ? '2nd choice: ' + shortDate(d.class_date_2) : 'no 2nd choice';
          roster.appendChild(h('div', { class: 'contact-row' }, [
            h('div', { class: 'contact-main' }, [
              h('strong', { text: (b.name || 'Unknown') + (d.guests ? ' · ' + d.guests : '') }),
              h('span', { class: 'contact-links' }, [
                b.email ? h('a', { href: 'mailto:' + b.email, text: b.email }) : null,
                b.email && b.phone ? h('span', { text: ' · ' }) : null,
                b.phone ? h('a', { href: 'tel:' + b.phone, text: b.phone }) : null
              ])
            ]),
            h('div', { class: 'contact-meta' }, [
              h('span', { class: 'order-when' + (d.class_date_2 ? '' : ' order-when--none'), text: second }),
              b.payment_status === 'paid' ? h('span', { class: 'chip chip--ok', text: 'Paid' }) : null
            ])
          ]));
        });
        card.appendChild(roster);

        if (c.underMin) {
          var p = c.preview || {};
          var targets = Object.keys(p.targets || {});
          var summary = [];
          if (p.moving) {
            summary.push(p.moving + ' booking' + (p.moving === 1 ? '' : 's') + ' (' + p.movingGuests + ' guest' + (p.movingGuests === 1 ? '' : 's') + ') move to ' +
              (targets.length === 1 ? shortDate(targets[0]) : targets.length + ' different dates'));
          }
          if (p.rebooking) {
            summary.push(p.rebooking + ' booking' + (p.rebooking === 1 ? '' : 's') + ' (' + p.rebookingGuests + ' guest' + (p.rebookingGuests === 1 ? '' : 's') + ') have no usable 2nd choice and will be emailed to rebook');
          }
          card.appendChild(h('p', { class: 'order-bits', text: 'If you move this class: ' + (summary.join(' · ') || 'nothing to move') }));

          if (targets.length > 1) {
            card.appendChild(h('p', { class: 'field__hint', text: 'Guests go to ' + targets.map(function (t) { return shortDate(t) + ' (' + p.targets[t] + ')'; }).join(', ') + ' — each to the date they chose.' }));
          }

          var btn = h('button', { class: 'btn btn--sm btn--danger', text: 'Move to 2nd choices', onclick: function () {
            var msg = 'Move the class on ' + shortDate(c.label) + '?\n\n';
            if (p.moving) msg += '• ' + p.moving + ' booking(s) move to their own 2nd-choice date and get an email.\n';
            if (p.rebooking) msg += '• ' + p.rebooking + ' booking(s) have no usable 2nd choice — they get an email asking them to pick a new Sunday.\n';
            msg += '\nThis sends real emails to guests. Continue?';
            if (!window.confirm(msg)) return;
            btn.disabled = true;
            api('orders', { method: 'POST', csrf: true, body: { action: 'push_class', date: c.label } }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) { toast(rr.body.emailed || 'Class moved.', rr.body.emailsFailed ? 'err' : 'ok'); renderShell(); }
              else { toast((rr.body && rr.body.error) || 'Could not move the class.', 'err'); btn.disabled = false; }
            }).catch(function () { toast('Network error.', 'err'); btn.disabled = false; });
          } });
          card.appendChild(h('div', { class: 'order-actions' }, [btn]));
        }

        wrap.appendChild(card);
      });
    }).catch(function () {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { class: 'notice', text: 'Could not load classes.' }));
    });
  }

  /* ---------- inquiry follow-up tracker ----------
     Inquiries were the one thing arriving through the website that nothing
     tracked: a question came in and the screen never said whether anyone had
     written back. These controls are Erika's own bookkeeping — marking one
     "replied" emails nobody, and the reminder is a date she sets herself. */
  var followupFilter = 'all';   // all | open | responded | due

  function fuChip(text, cls) { return h('span', { class: 'chip ' + (cls || ''), text: text }); }

  // 'Reminder today' / 'Reminder 3 days overdue' / 'Reminder in 5 days'.
  function reminderWord(r) {
    if (!r) return null;
    if (r.daysAway === 0) return 'Reminder today';
    if (r.daysAway === -1) return 'Reminder 1 day overdue';
    if (r.daysAway < 0) return 'Reminder ' + Math.abs(r.daysAway) + ' days overdue';
    if (r.daysAway === 1) return 'Reminder tomorrow';
    return 'Reminder in ' + r.daysAway + ' days';
  }

  function renderTracker(main, summary) {
    var card = h('div', { class: 'card' }, []);
    card.appendChild(h('h3', { class: 'card-title', text: 'Follow-ups' }));
    card.appendChild(h('p', {
      class: 'help',
      text: summary.total === 0
        ? 'Inquiries and wholesale enquiries appear here, so you can see at a glance who is still waiting on a reply.'
        : summary.open + ' waiting for a reply · ' + summary.responded + ' answered' +
          (summary.overdue ? ' · ' + summary.overdue + ' reminder' + (summary.overdue === 1 ? '' : 's') + ' overdue' : '') +
          (summary.dueNow ? ' · ' + summary.dueNow + ' due today' : '')
    }));

    var row = h('div', { class: 'filter-row' }, []);
    row.setAttribute('style', 'margin-top:14px; margin-bottom:0;');
    [['all', 'All'],
     ['open', 'Waiting for a reply (' + summary.open + ')'],
     ['responded', 'Answered (' + summary.responded + ')'],
     ['due', 'Reminders due (' + (summary.dueNow + summary.overdue) + ')']].forEach(function (t) {
      row.appendChild(h('button', {
        class: 'btn btn--sm ' + (followupFilter === t[0] ? '' : 'btn--ghost'), text: t[1],
        onclick: function () { followupFilter = t[0]; renderShell(); }
      }));
    });
    card.appendChild(row);
    main.appendChild(card);
  }

  /* Reminder date: a typed date, or a plain number meaning "that many days
     from today" — quicker than counting dates in your head mid-service. */
  function askReminderDate(current) {
    var raw = window.prompt(
      'Remind you about this on which day?\n\nType a date like 2026-09-20, or just a number of days from today (e.g. 3).',
      current || ''
    );
    if (raw == null) return null;
    raw = String(raw).trim();
    if (!raw) return null;
    if (/^[0-9]{1,3}$/.test(raw)) {
      var d = new Date();
      d.setDate(d.getDate() + parseInt(raw, 10));
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return raw;
  }

  var UBER_STATUS = { pending: 'Courier booked', pickup: 'Courier on the way to the market', pickup_complete: 'Picked up', dropoff: 'On the way to the guest', delivered: 'Delivered', canceled: 'Cancelled by Uber', returned: 'Returned to the market' };
  function renderOrders(main) {
    main.appendChild(h('div', { class: 'page-head' }, [
      h('h1', { text: 'Orders & Bookings' }),
      h('p', { text: 'Everything submitted through the website — pasta-shop orders, class bookings, and inquiries.' })
    ]));

    var tabs = h('div', { class: 'filter-row' }, []);
    // Reservations live in their own tab — this view covers everything else.
    [['all', 'All'], ['order', 'Pasta Shop & Meals'], ['class', 'Classes'], ['contact', 'Inquiries'], ['wholesale', 'Wholesale']].forEach(function (t) {
      tabs.appendChild(h('button', { class: 'btn btn--sm ' + (ordersFilter === t[0] ? '' : 'btn--ghost'), onclick: function () { ordersFilter = t[0]; renderShell(); } }, [t[1]]));
    });
    main.appendChild(tabs);

    var trackerWrap = h('div', {}, []);
    main.appendChild(trackerWrap);

    var listWrap = h('div', {}, [h('div', { class: 'boot', text: 'Loading…' })]);
    main.appendChild(listWrap);

    var path = 'orders' + (ordersFilter !== 'all' ? '?type=' + ordersFilter : '');
    api(path).then(function (r) {
      listWrap.innerHTML = '';
      if (r.status !== 200 || !r.body.ok) { listWrap.appendChild(h('div', { class: 'notice', text: (r.body && r.body.error) || 'Could not load orders.' })); return; }
      renderTracker(trackerWrap, r.body.followupSummary || { open: 0, responded: 0, dueNow: 0, overdue: 0, total: 0 });

      // Reservations are handled in the Reservations tab, never here.
      var orders = (r.body.orders || []).filter(function (o) { return o.type !== 'reservation'; });

      /* The follow-up filter narrows to tracked submissions only — picking
         "waiting for a reply" must not leave pasta orders on screen. */
      if (followupFilter !== 'all') {
        orders = orders.filter(function (o) {
          var f = o.followup;
          if (!f || !f.tracked || f.status === 'closed') return false;
          if (followupFilter === 'open') return f.status === 'open';
          if (followupFilter === 'responded') return f.status === 'responded';
          return !!(f.reminder && f.reminder.due);
        });
      }
      if (r.body.store === 'local') {
        listWrap.appendChild(h('div', { class: 'notice', text: 'Heads up: orders are stored locally on this server. On the live site a database keeps them permanently.' }));
      }
      if (!orders.length) { listWrap.appendChild(h('div', { class: 'card', text: 'Nothing here yet — new orders and bookings will appear as customers submit them.' })); return; }

      orders.forEach(function (o) {
        var d = o.details || {};
        var bits = [];
        if (d.item) bits.push(d.item + (d.quantity ? ' × ' + d.quantity : ''));
        // The class/table/pickup date now leads the card header, so the detail
        // line carries what the header can't: guests, the backup date, and any
        // move that has already happened.
        if (d.class_date && d.guests) bits.push(d.guests);
        if (d.class_date_2) bits.push('2nd choice: ' + shortDate(d.class_date_2));
        else if (d.class_date && !d.moved_from) bits.push('no 2nd choice');
        if (d.moved_from) bits.push('moved from ' + shortDate(d.moved_from));
        if (d.reservation_date && d.party_size) bits.push(d.party_size);
        if (d.pickup_day && d.pickup_time) bits.push('Pickup at ' + d.pickup_time);
        /* Delivery order: where it goes and what the guest paid for delivery. */
        var isDelivery = d.fulfillment === 'delivery' && (o.type === 'order' || !!d.staff_delivery);
        var ub = isDelivery ? (d.uber || null) : null;
        var ubActive = !!(ub && ub.delivery_id && ['delivered', 'canceled', 'returned'].indexOf(ub.status) < 0);
        if (isDelivery) {
          bits.push('Deliver to ' + d.delivery_address + (d.delivery_unit ? ', unit ' + d.delivery_unit : '') + ', ' + d.delivery_postal);
          if (d.delivery_fee_cents != null) bits.push((d.staff_delivery ? 'Delivery fee added to the order ' : 'Delivery fee paid ') + money(d.delivery_fee_cents));
        }
        if (d.school) bits.push(d.school + (d.grades ? ', ' + d.grades : '') + (d.students ? ', ' + d.students + ' students' : ''));
        if (d.preferred_dates) bits.push('Dates: ' + d.preferred_dates);
        if (d.allergies && d.allergies.toLowerCase() !== 'none') bits.push('Allergies: ' + d.allergies);
        if (d.notes) bits.push(d.notes);
        if (d.message) bits.push(d.message);

        var actions = h('div', { class: 'order-actions' }, []);
        function act(action, label, btnCls, extraBody, confirmMsg) {
          var b = h('button', { class: 'btn btn--sm ' + btnCls, text: label, onclick: function () {
            if (confirmMsg && !window.confirm(confirmMsg)) return;
            var payload = Object.assign({ id: o.id, action: action }, extraBody ? extraBody() : {});
            if (extraBody && payload.__abort) return;
            b.disabled = true;
            api('orders', { method: 'POST', csrf: true, body: payload }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) { toast(rr.body.emailed || 'Updated.', 'ok'); renderShell(); }
              else { toast((rr.body && rr.body.error) || 'Could not update.', 'err'); b.disabled = false; }
            }).catch(function () { toast('Network error.', 'err'); b.disabled = false; });
          } });
          return b;
        }
        var cancelled = !!d.cancelled;
        var unpaid = (o.payment_status === 'pending' || o.payment_status === 'reminded');
        if (!cancelled && unpaid) actions.appendChild(act('mark_paid', 'Mark paid', 'btn--green'));
        /* Send courier: only on a PAID delivery order with no courier out. It
           books a real Uber car, so it always asks first. */
        if (isDelivery && !d.staff_delivery && !cancelled && o.payment_status === 'paid' && !ubActive && !(ub && ub.status === 'delivered')) {
          actions.appendChild(act('send_courier', ub ? 'Send another courier' : 'Send courier', 'btn--green', null,
            'Send an Uber courier now for ' + (o.name || 'this order') + '? Do this when the order is packed. Uber charges da Cecot for the delivery.'));
        }
        /* Send by Uber: Erika orders a courier for an order that was not placed
           as a delivery (a pickup order, a catering inquiry). She types the
           address, sees Uber's live price, then sends. The server decides
           which orders may have one (uber_ok) and adds the fee to the order. */
        var uberForm = null;
        if (o.uber_ok) {
          var uStreet = h('input', { type: 'text', 'aria-label': 'Street address', placeholder: 'Street address', maxlength: '120', autocomplete: 'off', value: d.delivery_address || '' });
          var uUnit = h('input', { type: 'text', 'aria-label': 'Unit or buzzer (optional)', placeholder: 'Unit (optional)', maxlength: '40', autocomplete: 'off', value: d.delivery_unit || '' });
          var uPostal = h('input', { type: 'text', 'aria-label': 'Postal code', placeholder: 'Postal code', maxlength: '7', autocomplete: 'off', value: d.delivery_postal || '' });
          var uMsg = h('p', { class: 'order-bits uber-form__msg', role: 'status' });
          var uAddr = function () { return { id: o.id, delivery_address: uStreet.value, delivery_unit: uUnit.value, delivery_postal: uPostal.value }; };
          var uSend = h('button', { class: 'btn btn--sm btn--green', type: 'button', text: 'Send courier', hidden: '' });
          var uQuote = h('button', { class: 'btn btn--sm btn--ghost', type: 'button', text: 'Get the Uber price' });
          var stale = function () { uSend.hidden = true; uMsg.textContent = ''; };
          [uStreet, uUnit, uPostal].forEach(function (i) { i.addEventListener('input', stale); });
          uQuote.addEventListener('click', function () {
            uQuote.disabled = true; stale(); uMsg.textContent = 'Asking Uber…';
            api('orders', { method: 'POST', csrf: true, body: Object.assign({ action: 'uber_quote' }, uAddr()) }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) {
                var q = rr.body.quote;
                uMsg.textContent = 'Uber price: ' + q.fee + (q.minutes ? ', about ' + q.minutes + ' minutes' : '') + '. It is added to the order when you send.' + (rr.body.test ? ' Test mode: no real car, no charge.' : '');
                uSend.textContent = 'Send courier and add ' + q.fee;
                uSend.hidden = false;
              } else uMsg.textContent = (rr.body && rr.body.error) || 'Could not get a price.';
            }).catch(function () { uMsg.textContent = 'Network error.'; }).then(function () { uQuote.disabled = false; });
          });
          uSend.addEventListener('click', function () {
            if (!window.confirm('Send an Uber courier now for ' + (o.name || 'this order') + '? Do this when the order is packed. Uber charges da Cecot, and the delivery fee is added to this order.' + (o.email ? ' The customer is emailed the tracking link.' : ''))) return;
            uSend.disabled = true;
            api('orders', { method: 'POST', csrf: true, body: Object.assign({ action: 'arrange_delivery' }, uAddr()) }).then(function (rr) {
              if (rr.status === 200 && rr.body.ok) { toast(rr.body.emailed || 'Courier booked.', 'ok'); renderShell(); }
              else { toast((rr.body && rr.body.error) || 'Could not send the courier.', 'err'); uSend.disabled = false; }
            }).catch(function () { toast('Network error.', 'err'); uSend.disabled = false; });
          });
          uberForm = h('div', { class: 'uber-form', hidden: '' }, [
            h('p', { class: 'order-bits', text: 'Where is it going? Edmonton area only.' }),
            h('div', { class: 'uber-form__row' }, [uStreet, uUnit, uPostal]),
            h('div', { class: 'order-actions' }, [uQuote, uSend]),
            uMsg
          ]);
          actions.appendChild(h('button', { class: 'btn btn--sm btn--green', type: 'button', text: ub ? 'Send another Uber' : 'Send by Uber', onclick: function () {
            uberForm.hidden = !uberForm.hidden;
            if (!uberForm.hidden) uStreet.focus();
          } }));
        }
        if (isDelivery && ub && ub.delivery_id) actions.appendChild(act('refresh_delivery', 'Refresh status', 'btn--ghost'));
        if (isDelivery && ubActive) {
          actions.appendChild(act('cancel_courier', 'Cancel courier', 'btn--danger', null,
            'Cancel the Uber courier for ' + (o.name || 'this order') + '? Uber may still charge a fee if the courier is already on the way.'));
        }
        if (!cancelled && unpaid && o.email && o.payment_link_url) {
          actions.appendChild(act('send_reminder', 'Email payment reminder', 'btn--ghost', null,
            'Email ' + (o.name || 'the customer') + ' a payment reminder with their payment link?'));
        }
        var bookable = (o.type === 'order' || o.type === 'class' || o.type === 'reservation');
        if (!cancelled && bookable && (d.class_date || d.reservation_date || d.pickup_day)) {
          actions.appendChild(act('reschedule', 'Reschedule', 'btn--ghost', function () {
            var current = d.class_date || d.reservation_date || d.pickup_day;
            var nd = window.prompt('New date for this booking (the customer will be emailed):', current || '');
            if (nd == null || !nd.trim()) return { __abort: true };
            return { new_date: nd.trim() };
          }));
        }
        if (!cancelled && !(d.fulfilled) && (o.type === 'order' || o.type === 'class')) actions.appendChild(act('mark_fulfilled', 'Mark fulfilled', 'btn--ghost'));
        if (!cancelled && bookable) {
          actions.appendChild(act('cancel', 'Cancel booking', 'btn--danger', null,
            'Cancel this booking' + (o.email ? ' and email ' + (o.name || 'the customer') + '?' : '?')));
        }

        /* Inquiry / wholesale follow-up. No confirmation prompts: none of these
           reach the customer, so none of them need guarding. */
        var fu = o.followup;
        if (!cancelled && fu && fu.tracked) {
          if (fu.status === 'open') {
            actions.appendChild(act('mark_responded', 'Mark replied', 'btn--green', function () {
              var note = window.prompt('Anything to remember about your reply? (optional)', '');
              return note == null ? {} : { note: note };
            }));
          } else {
            actions.appendChild(act('reopen', 'Still open', 'btn--ghost'));
          }

          actions.appendChild(act('set_reminder', fu.reminder ? 'Change reminder' : 'Set reminder', 'btn--ghost', function () {
            var date = askReminderDate(fu.reminder ? fu.reminder.date : '');
            if (!date) return { __abort: true };
            var note = window.prompt('What is the reminder for? (optional)', (fu.reminder && fu.reminder.note) || '');
            return { date: date, note: note == null ? '' : note };
          }));
          if (fu.reminder) actions.appendChild(act('clear_reminder', 'Clear reminder', 'btn--ghost'));
        }

        listWrap.appendChild(h('div', { class: 'card order-card' }, [
          h('div', { class: 'order-top' }, [
            h('span', { class: 'chip chip--type', text: TYPE_LABEL[o.type] || o.type }),
            h('strong', { text: o.name || 'Unknown' }),
            statusChip(o),
            o.amount_cents != null ? h('span', { class: 'order-amt', text: money(o.amount_cents) }) : null,
            (d.rebook_requested_at && !d.moved_from) ? h('span', { class: 'chip chip--warn', text: 'Asked to rebook' }) : null,
            (fu && fu.tracked && fu.status === 'open') ? fuChip('Waiting for a reply', 'chip--warn') : null,
            (fu && fu.tracked && fu.status === 'responded') ? fuChip('Replied', 'chip--ok') : null,
            (fu && fu.reminder) ? fuChip(reminderWord(fu.reminder), fu.reminder.overdue ? 'chip--warn' : '') : null,
            (function () {
              var bd = bookingDate(o);
              return bd
                ? h('span', { class: 'order-when order-when--for', text: bd })
                : h('span', { class: 'order-when', text: when(o.created_at) });
            })()
          ]),
          bookingDate(o) ? h('p', { class: 'order-booked-at', text: 'booked ' + when(o.created_at) }) : null,
          bits.length ? h('p', { class: 'order-bits', text: bits.join(' · ') }) : null,
          (isDelivery && !ub && !d.staff_delivery) ? h('p', { class: 'order-bits order-uber', text: o.payment_status === 'paid' ? 'Paid. Tap Send courier when it is packed.' : 'Waiting for payment. The courier can be sent once this shows as paid.' }) : null,
          ub ? h('p', { class: 'order-bits order-uber' }, [
            h('span', { class: 'chip ' + (ub.status === 'delivered' ? 'chip--ok' : (ub.status === 'canceled' || ub.status === 'returned') ? 'chip--warn' : ''), text: UBER_STATUS[ub.status] || String(ub.status || 'Courier booked').replace(/_/g, ' ') }),
            ub.live_mode === false ? h('span', { class: 'chip chip--warn', text: 'Test delivery' }) : null,
            (ub.courier && ub.courier.name) ? h('span', { text: ' ' + ub.courier.name + (ub.courier.vehicle ? ' (' + ub.courier.vehicle + ')' : '') }) : null,
            ub.fee_cents != null ? h('span', { text: ' · Uber charged ' + money(ub.fee_cents) }) : null,
            String(ub.tracking_url || '').indexOf('https://') === 0 ? h('span', { text: ' · ' }) : null,
            String(ub.tracking_url || '').indexOf('https://') === 0 ? h('a', { href: ub.tracking_url, target: '_blank', rel: 'noopener', text: 'Track it' }) : null
          ]) : null,
          (fu && fu.respondedNote) ? h('p', { class: 'order-bits', text: 'Your note: ' + fu.respondedNote }) : null,
          (fu && fu.reminder && fu.reminder.note) ? h('p', { class: 'order-bits', text: 'Reminder: ' + fu.reminder.note }) : null,
          h('p', { class: 'order-contact' }, [
            o.email ? h('a', { href: 'mailto:' + o.email, text: o.email }) : null,
            o.email && o.phone ? h('span', { text: ' · ' }) : null,
            o.phone ? h('a', { href: 'tel:' + o.phone, text: o.phone }) : null
          ]),
          actions,
          uberForm
        ]));
      });
    }).catch(function () { listWrap.innerHTML = ''; listWrap.appendChild(h('div', { class: 'notice', text: 'Could not load orders.' })); });
  }


  boot();
})();
