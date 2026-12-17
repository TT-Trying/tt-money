'use strict';
/* TT Money v3 — Main Router, Centered Gargantua Dock, Gestures, Setup & Boot */

function skeleton(kind) {
  const rows = (n) => Array.from({ length: n }, () => h('div', { class: 'sk-row' }, h('span', { class: 'sk sk-a' }), h('span', { class: 'sk sk-b' })));
  if (kind === 'home') return [h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-hero' }), h('div', { class: 'sk sk-rail' }), h('div', { class: 'card' }, rows(4))];
  return [h('div', { class: 'card' }, rows(7))];
}

function isEditingMain() {
  const a = document.activeElement;
  return !!(a && a !== document.body && $('#main') && $('#main').contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName));
}

function go(view) {
  const dock = $('.dock');
  if (dock) dock.classList.remove('mini');
  if (view === S.view && !$('#v-' + view).hidden) { window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }); return; }
  const a = VIEWS.indexOf(S.view), b = VIEWS.indexOf(view);
  S.navDir = a < 0 || b < 0 ? 'up' : (b > a ? 'r' : 'l');
  S.view = view;
  document.body.dataset.view = view;
  if (Math.random() < meteorChance(new Date())) setTimeout(meteor, 380);
  if (view === 'list' && !S.month) S.month = curMonth();
  document.querySelectorAll('.tab').forEach((t) => {
    if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  bhReflex('soft');
  const show = () => {
    if (S.view !== view) return;
    window.scrollTo(0, 0);
    render();
    if (view === 'list') loadList(S.month, !!S.lists[S.month]);
  };
  if (S.viewKey && S.viewKey[view] === viewSig(view)) show(); else afterPaint(show);
}

function moveMonth(k) {
  S.month = shiftMonth(S.month, k);
  S.navDir = k > 0 ? 'r' : 'l';
  buzz(6);
  render();
  const title = $('#v-list .month-nav .v-title');
  springEl(title, [
    { opacity: 0, transform: `translate3d(${k > 0 ? 20 : -20}px, 0, 0) scale(.94)` },
    { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
  ], 300);
  loadList(S.month, !!S.lists[S.month]).then(() => {
    const next = shiftMonth(S.month, k);
    if (!S.lists[next] && next <= curMonth()) loadList(next, true);
  });
}

function render(opts) {
  opts = opts || {};
  if (opts.bg && isEditingMain()) { S.deferRender = true; return; }
  S.deferRender = false;
  const ds = dataSig();
  if (ds !== S.derivedSig || !S.boot) { derive(); S.derivedSig = ds; }
  const setup = !S.cfg || S.view === 'setup';
  const cur = setup ? 'setup' : S.view;
  const key = viewSig(cur);
  if (opts.bg && key === S.lastKey) return;
  S.lastKey = key;
  S.viewKey = S.viewKey || {};

  for (const v of ['setup', 'home', 'list', 'wallets']) $('#v-' + v).hidden = cur !== v;
  document.body.dataset.view = cur;
  updateSky(new Date(), cur);
  $('#tabs').hidden = setup;
  $('#btn-add').hidden = setup || !S.boot;
  const eyeBtn = $('#btn-eye');
  if (eyeBtn) eyeBtn.hidden = setup || !S.boot;
  document.querySelectorAll('.tab').forEach((b) => {
    if (b.dataset.view === S.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('.brand').textContent = { home: 'TT Money', list: 'รายการ', wallets: 'กระเป๋า', setup: 'ตั้งค่า' }[cur] || 'TT Money';

  const el = $('#v-' + cur);
  const sig = cur + '|' + (cur === 'list' ? S.month : '');
  const entering = S.rendered !== sig;
  el.classList.remove('enter', 'enter-l', 'enter-r', 'enter-up');

  let ready = true;
  const reuse = !setup && S.boot && !opts.force && S.viewKey[cur] === key && el.children.length;
  if (reuse) { /* reuse DOM */ }
  else if (setup) renderSetup();
  else if (!S.boot) { el.replaceChildren(...skeleton(cur === 'home' ? 'home' : 'list')); ready = false; }
  else if (cur === 'home') renderHome();
  else if (cur === 'list') ready = renderList();
  else if (cur === 'wallets') renderWallets();
  S.viewKey[cur] = ready && !setup ? key : null;

  if (entering && !reduceMotion()) {
    if (reuse) {
      const dx = S.navDir === 'r' ? 22 : S.navDir === 'l' ? -22 : 0;
      $('#main').animate([{ opacity: 0, transform: `translate3d(${dx}px, ${dx ? 0 : 12}px, 0)` }, { opacity: 1, transform: 'none' }],
        { duration: 300, easing: 'cubic-bezier(.05, .7, .1, 1)' });
    } else {
      [...el.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 7)));
      el.classList.add('enter', 'enter-' + (S.navDir || 'up'));
    }
  }
  if (ready) { S.rendered = sig; S.navDir = 'up'; }
  animateDynamic(el, entering);
}

function renderSetup() {
  const url = h('input', { class: 'input', id: 'cfg-url', type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://script.google.com/macros/s/.../exec', value: S.cfg ? S.cfg.url : '' });
  const token = h('input', { class: 'input', id: 'cfg-token', type: 'password', autocomplete: 'off', value: S.cfg ? S.cfg.token : '' });
  const err = h('p', { class: 'err', hidden: true });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'เชื่อมต่อ');
  const form = h('form', {
    class: 'stack card',
    onsubmit: async (e) => {
      e.preventDefault();
      const u = url.value.trim(), t = token.value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(u)) { err.textContent = 'URL ต้องเป็นลิงก์ Web app ของ Apps Script ที่ลงท้ายด้วย /exec'; err.hidden = false; return; }
      if (t.length < 20) { err.textContent = 'Token สั้นเกินไป คัดลอกมาจาก Execution log ให้ครบ'; err.hidden = false; return; }
      btn.disabled = true; btn.textContent = 'กำลังเชื่อมต่อ…'; err.hidden = true;
      const prev = S.cfg;
      S.cfg = { url: u, token: t };
      try {
        const boot = await api('bootstrap');
        if (prev && prev.url !== u) {
          S.lists = {}; S.listErr = {}; S.hist = null; S.ops = []; S.queue = [];
          S.presetsLocal = null; S.notBill = []; S.viewKey = {}; S.lastKey = '';
          ['ttm_lists', 'ttm_hist', 'ttm_queue', 'ttm_notbill', 'ttm_catWallet'].forEach((k) => LS.del(k));
        }
        S.server = boot; S.serverEpoch = S.epoch; S.lastRefresh = S.lastTry = Date.now();
        LS.set('ttm_cfg', S.cfg); LS.set('ttm_boot', boot);
        S.view = 'home'; render(); updateSync(); toast('เชื่อมต่อแล้ว');
        flushQueue();
      } catch (ex) {
        S.cfg = prev; err.textContent = ex.message; err.hidden = false;
        btn.disabled = false; btn.textContent = 'เชื่อมต่อ';
      }
    }
  },
  h('div', { class: 'field' }, h('label', { for: 'cfg-url', class: 'lbl' }, 'Web app URL'), url),
  h('div', { class: 'field' }, h('label', { for: 'cfg-token', class: 'lbl' }, 'Token'), token,
    h('label', { style: 'display:flex;align-items:center;gap:6px;font-size:12.5px;margin-top:4px;' }, h('input', { type: 'checkbox', onchange: (e) => { token.type = e.target.checked ? 'text' : 'password'; } }), 'แสดง token')),
  err, btn,
  S.cfg ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { S.view = 'wallets'; render(); } }, 'ยกเลิก') : null);
  $('#v-setup').replaceChildren(
    h('div', { style: 'margin-bottom:12px;' },
      h('h2', { class: 'v-title' }, 'เชื่อมแอพกับ Google Sheet'),
      h('p', { class: 'hint' }, 'ใส่ Web app URL และ Token จาก Apps Script ครั้งเดียว แอพจะจำไว้ในเครื่องนี้')),
    form);
}

// ------------------------------------------------------------ Sheet Focus, Press & Gestures
$('#sheet').addEventListener('focusin', (e) => {
  if (e.target.matches('input[type="text"], input[type="number"]')) $('#sheet').classList.add('typing');
});
$('#sheet').addEventListener('focusout', () => {
  setTimeout(() => { if (!$('#sheet').contains(document.activeElement) || !document.activeElement.matches('input')) $('#sheet').classList.remove('typing'); }, 50);
});

(function instantPress() {
  let cur = null;
  const clear = () => { if (cur) { cur.classList.remove('is-pressed'); cur = null; } };
  window.addEventListener('pointerdown', (e) => {
    clear();
    const b = e.target && e.target.closest ? e.target.closest('button, .day-chip') : null;
    if (b && !b.disabled) { cur = b; cur.classList.add('is-pressed'); }
  }, { passive: true });
  window.addEventListener('pointerup', clear, { passive: true });
  window.addEventListener('pointercancel', clear, { passive: true });
  window.addEventListener('scroll', clear, { passive: true, capture: true });
})();

(function pullToRefresh() {
  const ind = $('#ptr');
  const TH = 62;
  let y0 = null, dist = 0, raf = 0, pendingDy = 0;
  const reset = () => { ind.classList.add('back'); ind.style.transform = ''; ind.style.opacity = '0'; ind.classList.remove('ready'); };
  const paint = () => {
    raf = 0;
    if (y0 === null) return;
    if (pendingDy <= 0 || window.scrollY > 0) { dist = 0; ind.style.opacity = '0'; ind.style.transform = ''; return; }
    dist = Math.min(108, pendingDy * 0.48);
    ind.style.opacity = String(Math.min(1, dist / TH));
    ind.style.transform = reduceMotion() ? `translate3d(-50%, ${dist}px, 0)` : `translate3d(-50%, ${dist}px, 0) rotate(${dist * 3.5}deg)`;
    const ready = dist >= TH;
    if (ready && !ind.classList.contains('ready')) buzz(8);
    ind.classList.toggle('ready', ready);
  };
  window.addEventListener('touchstart', (e) => {
    y0 = null;
    if (!S.cfg || S.view === 'setup' || !$('#sheet').hidden || window.scrollY > 0 || e.touches.length !== 1) return;
    y0 = e.touches[0].clientY; dist = 0; pendingDy = 0;
    ind.classList.remove('back');
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    pendingDy = e.touches[0].clientY - y0;
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const cancelPull = () => { y0 = null; dist = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } reset(); };
  window.addEventListener('touchend', () => {
    if (y0 === null) return;
    y0 = null; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (dist >= TH) {
      ind.classList.add('back', 'loading');
      ind.style.transform = `translate3d(-50%, ${TH * 0.78}px, 0)`;
      syncNow(false).finally(() => { ind.classList.remove('loading'); reset(); });
    } else reset();
    dist = 0;
  }, { passive: true });
  window.addEventListener('touchcancel', cancelPull, { passive: true });
})();

(function sheetDragToClose() {
  const s = $('#sheet'), m = $('#main');
  let y0 = null, x0 = 0, dy = 0, t0 = 0, raf = 0;
  const paint = () => {
    raf = 0;
    if (y0 === null || dy <= 0) return;
    s.style.transform = `translate3d(0, ${dy}px, 0)`;
    const p = Math.min(1, dy / 260);
    m.style.transition = 'none';
    m.style.transform = `scale(${(0.955 + 0.045 * p).toFixed(4)}) translate3d(0, ${(8 * (1 - p)).toFixed(1)}px, 0)`;
    m.style.opacity = String((0.62 + 0.38 * p).toFixed(3));
  };
  s.addEventListener('touchstart', (e) => {
    y0 = null;
    if (!sheetOpen() || s.classList.contains('grow') || e.touches.length !== 1 || reduceMotion()) return;
    const handle = e.target.closest('.sheet-grab, .sheet-head, .amount-display');
    if (!handle || e.target.closest('button')) return;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; t0 = performance.now();
    s.classList.remove('snap-back', 'opening');
  }, { passive: true });
  s.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    const my = e.touches[0].clientY - y0, mx = e.touches[0].clientX - x0;
    if (dy === 0 && Math.abs(mx) > Math.abs(my)) { y0 = null; return; }
    dy = Math.max(0, my);
    if (dy > 2) { s.classList.add('dragging'); clearTimeout(coverTimer); document.body.classList.remove('sheet-covered'); }
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const cancelDrag = () => {
    if (y0 === null) return; y0 = null; dy = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    m.style.transition = ''; m.style.transform = ''; m.style.opacity = '';
    s.classList.remove('dragging', 'snap-back'); s.style.transform = '';
    if (sheetOpen()) setCover(true);
  };
  s.addEventListener('touchend', () => {
    if (y0 === null) return; y0 = null; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    m.style.transition = '';
    const dt = Math.max(1, performance.now() - t0), vel = dy / dt;
    if (dy > 88 || (dy > 32 && vel > 0.65)) closeSheet();
    else if (dy > 0) {
      s.classList.remove('dragging'); s.classList.add('snap-back'); s.style.transform = '';
      m.style.transform = ''; m.style.opacity = '';
      setTimeout(() => s.classList.remove('snap-back'), 290);
      setCover(true);
    }
    dy = 0;
  }, { passive: true });
  s.addEventListener('touchcancel', cancelDrag, { passive: true });
})();

(function swipeMonths() {
  const v = $('#v-list');
  let x0 = null, y0 = 0, dx = 0, locked = 0, raf = 0;
  const paint = () => { raf = 0; const box = $('#list-results'); if (box && locked === 1) box.style.transform = `translate3d(${(dx * 0.24).toFixed(1)}px, 0, 0)`; };
  v.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1 && !e.target.closest('input')) {
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = 0;
      const box = $('#list-results'); if (box) box.style.transition = 'none';
    }
  }, { passive: true });
  v.addEventListener('touchmove', (e) => {
    if (x0 === null || reduceMotion()) return;
    dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
    if (!locked) locked = Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3 ? 1 : (Math.abs(dy) > 12 ? -1 : 0);
    if (locked === 1 && !raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const cancelSwipe = () => { x0 = null; dx = 0; locked = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } const box = $('#list-results'); if (box) { box.style.transition = ''; box.style.transform = ''; } };
  v.addEventListener('touchend', (e) => {
    if (x0 === null) return; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    const t = e.changedTouches[0], fx = t.clientX - x0, fy = t.clientY - y0; x0 = null;
    const box = $('#list-results');
    if (Math.abs(fx) > 68 && Math.abs(fy) < 48) { if (box) { box.style.transition = ''; box.style.transform = ''; } moveMonth(fx < 0 ? 1 : -1); }
    else if (box && locked === 1) { box.style.transition = 'transform .24s cubic-bezier(.22, 1, .36, 1)'; box.style.transform = ''; }
    locked = 0; dx = 0;
  }, { passive: true });
  v.addEventListener('touchcancel', cancelSwipe, { passive: true });
})();

(function scrollChrome() {
  let lastY = window.scrollY, lastView = S.view, ticking = false, bhDist = 0;
  const bh = {
    ring: $('#btn-add .bh-ring'), lens: $('#btn-add .bh-lensing'), sw: [...document.querySelectorAll('#btn-add .bh-swirl')],
    infA: $('#btn-add .bh-infall.a'), infB: $('#btn-add .bh-infall.b'), reflex: $('#tabs .dock-reflex'),
    wRing: $('.o-wallets .bh-ring'), wLens: $('.o-wallets .bh-lensing'), wSw: [...document.querySelectorAll('.o-wallets .bh-swirl')]
  };
  const setInfall = (el, p, initB) => {
    if (!el) return;
    const rot = (130 * p).toFixed(1), sc = (1.28 + (0.34 - 1.28) * p).toFixed(3);
    let op = initB ? 0.52 : 0;
    if (!initB) op = p < 0.2 ? (p / 0.2) * 0.82 : p <= 0.8 ? 0.82 + (0.68 - 0.82) * ((p - 0.2) / 0.6) : 0.68 * (1 - (p - 0.8) / 0.2);
    el.style.transform = `rotate(${rot}deg) scale(${sc})`;
    el.style.opacity = op.toFixed(3);
  };
  const applyBhScroll = () => {
    if (reduceMotion()) return;
    const d = bhDist, rDeg = (d * 0.75).toFixed(2) + 'deg', lDeg = (-d * 0.338).toFixed(2) + 'deg', swTf = `rotate(${(-d * 0.5625).toFixed(2)}deg)`;
    if (bh.ring) bh.ring.style.rotate = rDeg;
    if (bh.lens) bh.lens.style.rotate = lDeg;
    for (const s of bh.sw) s.style.transform = swTf;
    const pA = (d % 320) / 320, pB = ((d + 160) % 320) / 320;
    setInfall(bh.infA, pA, false); setInfall(bh.infB, pB, d === 0);
    if (bh.reflex) {
      const w = 0.5 - 0.5 * Math.cos(pA * Math.PI * 2);
      bh.reflex.style.opacity = (0.44 + 0.50 * w).toFixed(2);
      bh.reflex.style.scale = `${(0.96 + 0.20 * w).toFixed(3)} 1`;
    }
    if (S.view === 'wallets') {
      if (bh.wRing) bh.wRing.style.rotate = rDeg;
      if (bh.wLens) bh.wLens.style.rotate = lDeg;
      for (const s of bh.wSw) s.style.transform = swTf;
    }
  };
  const dock = $('.dock'), top = $('.top');
  applyBhScroll();
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      if (dock) { if (y > lastY + 6 && y > 120) dock.classList.add('mini'); else if (y < lastY - 6 || y < 40) dock.classList.remove('mini'); }
      if (top) top.classList.toggle('scrolled', y > 4);
      if (S.view === lastView && !sheetOpen() && !reduceMotion()) {
        const dy = Math.abs(y - lastY);
        if (dy > 0) {
          const step = Math.min(dy, 120);
          bhDist += step; applyBhScroll();
          if (S.view === 'home' && (y < 680 || lastY < 680)) { orbitDist += step; applyOrbitAngles(); }
        }
      }
      lastY = y; lastView = S.view; ticking = false;
    });
  }, { passive: true });
})();

// ------------------------------------------------------------ Black Hole Burst & Boot
function openWithBurst() {
  if (!S.boot || bursting || sheetOpen()) return;
  const fab = $('#btn-add');
  armSheetClose();
  if (reduceMotion() || !document.body.animate) { openEntry(null); return; }
  bursting = true;
  const r = fab.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const bh = fab.querySelector('.bh');
  if (bh) bh.animate([
    { transform: 'scale(1) rotate(0deg)' }, { transform: 'scale(.91) rotate(4deg)', offset: 0.16 },
    { transform: 'scale(1.30) rotate(-9deg)', offset: 0.62 }, { transform: 'scale(.96) rotate(2deg)', offset: 0.84 }, { transform: 'scale(1) rotate(0deg)' }
  ], { duration: 720, easing: 'cubic-bezier(.25, .1, .2, 1)' });
  const glow = fab.querySelector('.bh-glow');
  if (glow) glow.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.54)', opacity: 1, offset: 0.60 }, { transform: 'scale(1)', opacity: 1 }], { duration: 680, easing: 'cubic-bezier(.3, 0, .2, 1)' });
  const ring = fab.querySelector('.bh-ring');
  if (ring) ring.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(240deg)' }], { duration: 640, easing: 'cubic-bezier(.45, .05, .2, 1)' });
  const lens = fab.querySelector('.bh-lensing');
  if (lens) lens.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-160deg)' }], { duration: 640, easing: 'cubic-bezier(.45, .05, .2, 1)' });
  swallowTabs(cx, cy);
  const t0 = performance.now();
  afterPaint(() => { bursting = false; openEntry(null, { plain: true, grow: { cx, cy, voidDelay: Math.max(0, 140 - (performance.now() - t0)) } }); });
}

const EYE_ON = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 6.6A9.8 9.8 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a16.5 16.5 0 0 1-3.1 3.7M6.3 7.7A16.5 16.5 0 0 0 2.5 12s3.5 5.5 9.5 5.5a9.4 9.4 0 0 0 4.3-1"/><path d="M3 3l18 18"/></svg>';
function syncEyeBtn() {
  document.body.classList.toggle('hide-bal', !!S.hideBal);
  const b = $('#btn-eye');
  if (!b) return;
  b.setAttribute('aria-pressed', String(!!S.hideBal));
  b.setAttribute('aria-label', S.hideBal ? 'แสดงยอดเงิน' : 'ซ่อนยอดเงิน');
  b.innerHTML = S.hideBal ? EYE_OFF : EYE_ON;
}
if ($('#btn-eye')) {
  $('#btn-eye').addEventListener('click', () => {
    buzz(6); S.hideBal = !S.hideBal; LS.set('ttm_hide', S.hideBal); syncEyeBtn();
    springEl($('#btn-eye'), [{ transform: 'scale(.86)' }, { transform: 'scale(1.08)', offset: 0.5 }, { transform: 'scale(1)' }], 240);
  });
}
syncEyeBtn();

function ensureBhLens() {
  if ($('#bh-lens-svg')) return;
  const N = 132, half = (N - 1) / 2, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext && cv.getContext('2d'); if (!ctx) return;
  const img = ctx.createImageData(N, N), d = img.data;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x - half) / half, dy = (y - half) / half, r = Math.hypot(dx, dy);
    let ux = 0, uy = 0;
    if (r > 0.001 && r < 1) {
      const nx = dx / r, ny = dy / r, env = Math.pow(1 - r, 1.65) * sm(0.08, 0.26, r);
      const rad = -0.92 * env, swirl = 0.42 * env * (1 - 0.3 * r);
      ux = Math.max(-0.5, Math.min(0.5, nx * rad - ny * swirl));
      uy = Math.max(-0.5, Math.min(0.5, ny * rad + nx * swirl));
    }
    const i = (y * N + x) * 4;
    d[i] = Math.max(0, Math.min(255, Math.round(128 + ux * 254)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(128 + uy * 254)));
    d[i + 2] = 128; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = el('svg', { id: 'bh-lens-svg', 'aria-hidden': 'true', style: 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none' });
  const flt = el('filter', { id: 'bh-lens', x: '0%', y: '0%', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' });
  flt.append(
    el('feImage', { x: '0', y: '0', width: String(N), height: String(N), preserveAspectRatio: 'none', result: 'map', href: cv.toDataURL('image/png') }),
    el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: '44', xChannelSelector: 'R', yChannelSelector: 'G' })
  );
  const defs = el('defs', {}); defs.append(flt); svg.append(defs); document.body.append(svg);
}
function syncBhWarp() {
  if (S.bhWarp) ensureBhLens();
  document.body.classList.toggle('bh-warp-on', !!S.bhWarp);
}
syncBhWarp();

document.addEventListener('keydown', (e) => {
  if (!sheetOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (S.sheetMode === 'presets') { if (e.key === 'Escape' && !S.closeWatcher) closeSheet({ burst: true }); return; }
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (/^[0-9]$/.test(e.key)) keyPress(e.key);
  else if (e.key === '.') keyPress('.');
  else if (e.key === 'Backspace') keyPress('del');
  else if (e.key === 'Enter' && !(e.target && e.target.closest('button'))) submitEntry();
  else if (e.key === 'Escape' && !S.closeWatcher) closeSheet({ burst: true });
});
$('#main').addEventListener('focusout', () => {
  setTimeout(() => { if (S.deferRender && !isEditingMain()) render({ bg: true }); }, 0);
});
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { buzz(5); go(b.dataset.view); }));
meteorWelcome(new Date());
dayFlyWelcome();
$('#btn-add').addEventListener('pointerdown', () => bhReflex('tap'));
$('#btn-add').addEventListener('click', () => { buzz(8); openWithBurst(); });
if (history.state && history.state.ttmSheet) { try { history.replaceState(null, ''); } catch (e) { /* ignore */ } }
window.addEventListener('popstate', () => {
  if (S.ignorePop) { clearTimeout(ignorePopTimer); S.ignorePop = false; return; }
  if (sheetOpen()) closeSheet({ burst: true, fromPop: true });
});

$('#btn-refresh').addEventListener('click', () => syncNow(false));
window.addEventListener('online', () => { updateSync(); syncNow(true); });
window.addEventListener('offline', updateSync);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.cfg && Date.now() - S.lastTry > 5000) syncNow(true);
});
setInterval(() => {
  if (document.visibilityState === 'visible') updateSky(new Date(), S.view);
  if (document.visibilityState !== 'visible' || !navigator.onLine || !S.cfg || S.view === 'setup') return;
  if (Date.now() - S.lastTry >= POLL_MS) syncNow(true);
  else updateSync();
}, 5000);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; if (S.view === 'wallets') render(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('มีเวอร์ชันใหม่ของแอพ', { label: 'โหลดใหม่', fn: () => location.reload() });
    hadController = true;
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

render();
updateSync();
if (S.cfg) syncNow(true);
