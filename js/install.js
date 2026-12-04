// "Install app" support: our own button and a one-time tip instead of the
// browser's automatic install popup. No dependencies and nothing app-specific
// in this file, so it is copied as-is between Conjuga (install.js) and Repaso
// (js/install.js), like tour.js. Load it as a plain script in <head>, so it is
// there when the browser says the app can be installed.
//
//   Install.available()   'prompt' (Chrome/Edge/Samsung on Android, desktop
//                         Chrome), 'ios' (Safari: Share -> Add to Home Screen),
//                         or null (already installed, or no way to install)
//   Install.prompt()      shows the browser's own install confirmation (or the
//                         iPhone instructions); resolves 'accepted',
//                         'dismissed', 'ios' or 'unavailable'
//   Install.onChange(fn)  called when available() may have changed
//   Install.tip({ key, appName, minDays, delay })
//                         once per browser: a small card at the bottom offering
//                         to install, from the minDays-th day the app is opened
//                         (default 2), delay ms after load (default 20 s), and
//                         only while no dialog or tour is open. Either button
//                         dismisses it for good.
//
// The browser's final "Install app?" confirmation can't be replaced; this only
// decides when it is offered. Firefox on Android has no install event, so there
// people use the browser menu. Opened as an installed app, it also holds the
// launch logo a moment longer (see Launch logo below). Style reads the host app's CSS variables
// (--card, --ink, --muted, --accent, --accent-ink, --border, --shadow).
(function () {
  var deferred = null;
  var listeners = [];

  // --- Launch logo ---------------------------------------------------------
  // Opened as an installed app, Android shows its own splash (the manifest's
  // icon on background_color) only until the page first paints, which can be
  // a blink. This carries it on: the same icon on the same background, held
  // until SPLASH_MS after launch (and the page has loaded), then faded out.
  // Once per launch (sessionStorage), so moving between pages doesn't repeat
  // it; a redirect during launch (Conjuga's last-language jump) keeps the
  // same clock. Icon: the page's apple-touch-icon; colour: its first
  // theme-color meta, which both apps set to the manifest's background.
  var SPLASH_MS = 900;
  (function splash() {
    var standaloneNow = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    if (!standaloneNow) return;
    var start;
    try {
      if (sessionStorage.getItem('splash_done')) return;
      start = +sessionStorage.getItem('splash_start') || Date.now();
      sessionStorage.setItem('splash_start', String(start));
    } catch (e) { start = Date.now(); }
    if (Date.now() - start > SPLASH_MS + 3000) return; // stale: not a launch

    var iconLink = document.querySelector('link[rel="apple-touch-icon"]');
    var meta = document.querySelector('meta[name="theme-color"]');
    var icon = iconLink ? iconLink.getAttribute('href') : '';
    var bg = meta ? meta.getAttribute('content') : '#ffffff';
    var root = document.documentElement;
    var s = document.createElement('style');
    s.textContent =
      'html.app-splash::before{content:"";position:fixed;inset:0;z-index:2147483647;' +
      'background:' + bg + ' url("' + icon + '") center/128px 128px no-repeat;' +
      'transition:opacity .3s ease;pointer-events:none}' +
      'html.app-splash.app-splash-out::before{opacity:0}' +
      '@media (prefers-reduced-motion:reduce){html.app-splash::before{transition:none}}';
    (document.head || root).appendChild(s);
    root.classList.add('app-splash');

    function finish() {
      var wait = Math.max(0, SPLASH_MS - (Date.now() - start));
      setTimeout(function () {
        try { sessionStorage.setItem('splash_done', '1'); } catch (e) { /* ignore */ }
        root.classList.add('app-splash-out');
        setTimeout(function () { root.classList.remove('app-splash', 'app-splash-out'); }, 350);
      }, wait);
    }
    if (document.readyState === 'complete') finish();
    else window.addEventListener('load', finish);
  })();

  function changed() {
    listeners.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
  }

  function standalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }

  function ios() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); // no automatic popup: we offer it ourselves
    deferred = e;
    changed();
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    hideCard();
    changed();
  });

  function available() {
    if (standalone()) return null;
    if (deferred) return 'prompt';
    if (ios()) return 'ios';
    return null;
  }

  // --- The card (tip and iPhone instructions) ------------------------------
  var card = null;

  function injectStyle() {
    if (document.getElementById('install-style')) return;
    var s = document.createElement('style');
    s.id = 'install-style';
    s.textContent =
      '.install-card{position:fixed;left:50%;bottom:calc(1rem + env(safe-area-inset-bottom,0px));transform:translateX(-50%);' +
      'width:min(26rem,calc(100vw - 2rem));box-sizing:border-box;z-index:900;padding:0.9rem 1rem;border-radius:14px;' +
      'background:var(--card,#fff);color:var(--ink,#222);border:1px solid var(--border,#ddd);' +
      'box-shadow:var(--shadow,0 6px 24px rgba(0,0,0,.18));font:inherit;animation:install-in .25s ease-out}' +
      '.install-card p{margin:0 0 0.2rem;font-weight:600}' +
      '.install-card small{display:block;color:var(--muted,#666);margin-bottom:0.7rem;line-height:1.35}' +
      '.install-card .install-row{display:flex;gap:0.5rem;justify-content:flex-end}' +
      '.install-card button{font:inherit;border-radius:999px;padding:0.4rem 0.9rem;cursor:pointer;' +
      'border:1px solid var(--border,#ddd);background:transparent;color:var(--ink,#222)}' +
      '.install-card button.install-yes{background:var(--accent,#c1502e);color:var(--accent-ink,#fff);border-color:transparent}' +
      '@keyframes install-in{from{opacity:0;transform:translate(-50%,0.6rem)}to{opacity:1;transform:translate(-50%,0)}}' +
      '@media (prefers-reduced-motion:reduce){.install-card{animation:none}}';
    document.head.appendChild(s);
  }

  function hideCard() {
    if (card) { card.remove(); card = null; }
  }

  // buttons: [{ text, primary, onClick }]
  function showCard(title, text, buttons) {
    hideCard();
    injectStyle();
    card = document.createElement('div');
    card.className = 'install-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', title);
    var p = document.createElement('p');
    p.textContent = title;
    var small = document.createElement('small');
    small.textContent = text;
    var row = document.createElement('div');
    row.className = 'install-row';
    buttons.forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b.text;
      if (b.primary) btn.className = 'install-yes';
      btn.addEventListener('click', function () { hideCard(); if (b.onClick) b.onClick(); });
      row.appendChild(btn);
    });
    card.appendChild(p);
    card.appendChild(small);
    card.appendChild(row);
    document.body.appendChild(card);
  }

  function iosHelp(appName) {
    showCard(
      'Add ' + (appName || 'this app') + ' to your Home Screen',
      'In Safari, tap the Share button (the square with an arrow), then "Add to Home Screen".',
      [{ text: 'Got it', primary: true }]
    );
  }

  var lastAppName = '';

  function prompt() {
    var kind = available();
    if (kind === 'ios') { iosHelp(lastAppName); return Promise.resolve('ios'); }
    if (kind !== 'prompt') return Promise.resolve('unavailable');
    var e = deferred;
    deferred = null; // a prompt event can only be used once
    hideCard();
    e.prompt();
    return e.userChoice.then(function (c) {
      changed();
      return c && c.outcome === 'accepted' ? 'accepted' : 'dismissed';
    }, function () { changed(); return 'dismissed'; });
  }

  // --- The one-time tip ----------------------------------------------------
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch (e) { return null; }
  }

  function busy() {
    return !!document.querySelector('dialog[open], .tour-root');
  }

  function tip(opts) {
    opts = opts || {};
    var key = opts.key || 'install_tip_v1';
    lastAppName = opts.appName || lastAppName;
    if (store(key)) return;

    // Count the days the app has been opened on (up to minDays).
    var minDays = opts.minDays || 2;
    var today = new Date().toISOString().slice(0, 10);
    var days = [];
    try { days = JSON.parse(store(key + '_days') || '[]'); } catch (e) { days = []; }
    if (days.indexOf(today) === -1) { days.push(today); days = days.slice(-minDays); store(key + '_days', JSON.stringify(days)); }
    if (days.length < minDays) return;

    var tries = 0;
    function attempt() {
      if (store(key) || !available()) return; // installed, or seen meanwhile
      if (busy() && tries++ < 30) { setTimeout(attempt, 10000); return; }
      if (busy()) return;
      store(key, '1');
      var name = opts.appName || 'this app';
      if (available() === 'ios') {
        showCard('Add ' + name + ' to your Home Screen',
          'It opens full screen like an app. In Safari, tap Share, then "Add to Home Screen".',
          [{ text: 'Not now' }, { text: 'Got it', primary: true }]);
      } else {
        showCard('Install ' + name, 'Open it from your home screen like an app. It works offline too.',
          [{ text: 'Not now' }, { text: 'Install', primary: true, onClick: prompt }]);
      }
    }
    setTimeout(attempt, opts.delay == null ? 20000 : opts.delay);
  }

  window.Install = {
    available: available,
    prompt: prompt,
    tip: tip,
    onChange: function (fn) { listeners.push(fn); },
    // Tell the tip it is no longer needed (for example after installing from Settings).
    seen: function (key) { store(key || 'install_tip_v1', '1'); hideCard(); },
    appName: function (name) { lastAppName = name; },
  };
})();
