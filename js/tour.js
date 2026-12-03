// Guided tour engine: a welcome card, then a spotlight that walks through the
// page one control at a time. No dependencies and nothing app-specific in this
// file, so it can be copied as-is (with tour.css) into another app -- the
// steps live elsewhere (see tour-steps.js) and are plain data:
//
//   Tour.start([
//     { title: 'Welcome', text: '...' },                         // no target = centered card
//     { target: '#thing', title: 'A thing', text: '...' },       // selector or () => element
//   ]);
//   Tour.autoStart('my_app_tour_v1', steps);   // once per browser, remembered in localStorage
//
// Style comes from tour.css, which reads the host app's CSS variables
// (--card, --ink, --muted, --accent, --accent-ink, --border, --shadow) and
// falls back to neutral defaults when they aren't defined.
(function () {
  var current = null;

  function resolve(target) {
    var el = typeof target === 'function' ? target() : target ? document.querySelector(target) : null;
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? el : null; // hidden elements get a centered card
  }

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function start(steps, opts) {
    if (current) current.close(false);
    opts = opts || {};
    var index = 0;
    var returnFocus = document.activeElement;

    var root = mk('div', 'tour-root');
    root.appendChild(mk('div', 'tour-block')); // swallows clicks on the page underneath
    var spot = mk('div', 'tour-spot');
    root.appendChild(spot);

    var tip = mk('div', 'tour-tip');
    tip.setAttribute('role', 'dialog');
    tip.setAttribute('aria-modal', 'true');
    tip.setAttribute('aria-live', 'polite');
    var arrow = mk('div', 'tour-arrow');
    var title = mk('div', 'tour-title');
    var text = mk('div', 'tour-text');
    var foot = mk('div', 'tour-foot');
    var count = mk('span', 'tour-count');
    var skip = mk('button', 'tour-skip', 'Skip');
    var back = mk('button', 'tour-btn tour-back', 'Back');
    var next = mk('button', 'tour-btn tour-next tour-primary', 'Next');
    [skip, back, next].forEach(function (b) { b.type = 'button'; });
    var btns = mk('span', 'tour-btns');
    btns.appendChild(back);
    btns.appendChild(next);
    foot.appendChild(count);
    foot.appendChild(skip);
    foot.appendChild(btns);
    tip.appendChild(arrow);
    tip.appendChild(title);
    tip.appendChild(text);
    tip.appendChild(foot);
    root.appendChild(tip);
    document.body.appendChild(root);

    var PAD = 6;
    var MARGIN = 12;

    function place() {
      var step = steps[index];
      var el = resolve(step.target);
      var vw = document.documentElement.clientWidth;
      var vh = window.innerHeight;

      tip.style.width = Math.min(320, vw - MARGIN * 2) + 'px';
      var tw = tip.offsetWidth;
      var th = tip.offsetHeight;

      if (!el) {
        root.classList.add('tour-dim');
        spot.style.display = 'none';
        arrow.style.display = 'none';
        tip.style.left = Math.max(MARGIN, (vw - tw) / 2) + 'px';
        tip.style.top = Math.max(MARGIN, (vh - th) / 2) + 'px';
        return;
      }

      root.classList.remove('tour-dim');
      var r = el.getBoundingClientRect();
      spot.style.display = 'block';
      spot.style.left = r.left - PAD + 'px';
      spot.style.top = r.top - PAD + 'px';
      spot.style.width = r.width + PAD * 2 + 'px';
      spot.style.height = r.height + PAD * 2 + 'px';

      // Below the target if it fits, otherwise above, otherwise beside/overlapping.
      var below = r.bottom + PAD + 14 + th <= vh - MARGIN;
      var above = r.top - PAD - 14 - th >= MARGIN;
      var top;
      var side = 'below';
      if (below) {
        top = r.bottom + PAD + 14;
      } else if (above) {
        top = r.top - PAD - 14 - th;
        side = 'above';
      } else {
        top = Math.max(MARGIN, Math.min(vh - th - MARGIN, r.bottom + PAD + 14));
      }
      var cx = r.left + r.width / 2;
      var left = Math.max(MARGIN, Math.min(vw - tw - MARGIN, cx - tw / 2));
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';

      arrow.style.display = below || above ? 'block' : 'none';
      arrow.className = 'tour-arrow ' + (side === 'above' ? 'tour-arrow-bottom' : 'tour-arrow-top');
      arrow.style.left = Math.max(16, Math.min(tw - 28, cx - left - 6)) + 'px';
    }

    function show() {
      var step = steps[index];
      var el = resolve(step.target);
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      title.textContent = step.title || '';
      title.style.display = step.title ? '' : 'none';
      text.textContent = typeof step.text === 'function' ? step.text() : step.text || '';
      count.textContent = steps.length > 1 ? index + 1 + ' / ' + steps.length : '';
      back.style.visibility = index === 0 ? 'hidden' : 'visible';
      var last = index === steps.length - 1;
      next.textContent = last ? 'Done' : index === 0 ? "Let's go" : 'Next';
      skip.style.visibility = last ? 'hidden' : 'visible';
      place();
      next.focus({ preventScroll: true });
    }

    function go(delta) {
      var n = index + delta;
      if (n < 0) return;
      if (n >= steps.length) { close(true); return; }
      index = n;
      show();
    }

    function close(finished) {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      if (root.parentNode) root.parentNode.removeChild(root);
      current = null;
      if (opts.onClose) opts.onClose(finished);
      if (returnFocus && returnFocus.focus && document.contains(returnFocus)) {
        try { returnFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }

    // Capture phase + stopImmediatePropagation so the app's own Enter/Escape
    // handlers (e.g. "Enter starts the round") don't also fire under the tour.
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation(); close(false);
      } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && e.target !== skip && e.target !== back)) {
        e.preventDefault(); e.stopImmediatePropagation(); go(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault(); e.stopImmediatePropagation(); go(-1);
      } else if (e.key === 'Tab') {
        // keep focus inside the tour card
        var f = [skip, back, next].filter(function (b) { return b.style.visibility !== 'hidden'; });
        var i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
      }
    }

    next.addEventListener('click', function () { go(1); });
    back.addEventListener('click', function () { go(-1); });
    skip.addEventListener('click', function () { close(false); });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);

    current = { close: close };
    show();
  }

  // Show the tour once per browser. If storage is unavailable (private mode,
  // file://) we skip the automatic run rather than nag on every visit; the
  // manual replay button still works.
  function autoStart(key, steps, delay) {
    try {
      if (localStorage.getItem(key)) return;
    } catch (e) {
      return;
    }
    setTimeout(function () {
      start(steps, {
        onClose: function () {
          try { localStorage.setItem(key, '1'); } catch (e) { /* ignore */ }
        }
      });
    }, delay == null ? 700 : delay);
  }

  window.Tour = { start: start, autoStart: autoStart };
})();
