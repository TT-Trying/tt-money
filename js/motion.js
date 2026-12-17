'use strict';
/* TT Money v3 — Motion, Delights & GPU-Only WAAPI Effects
 * Rules: composite-only (transform / opacity / clip-path), check reduceMotion() before WAAPI,
 * read layout rects/fonts before writing DOM (avoid layout thrashing).
 */

const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms || 10); } catch (e) { /* ignore */ } };
const sheetOpen = () => { const s = $('#sheet'); return !!(s && !s.hidden); };

function afterPaint(fn) {
  if (reduceMotion()) { fn(); return; }
  requestAnimationFrame(() => setTimeout(fn, 0));
}

function springEl(el, frames, dur, easing) {
  if (!el || reduceMotion() || !el.animate) return;
  try { el.animate(frames, { duration: dur || 280, easing: easing || 'cubic-bezier(.22, 1, .36, 1)' }); } catch (e) { /* ignore */ }
}

const tw = (key, value, cls, count) => h('span', { class: cls || null, 'data-tw': key, 'data-v': value, 'data-count': count ? '1' : null }, money(value));

function tween(el, from, to) {
  if (el._tw) cancelAnimationFrame(el._tw);
  const ints = Number.isInteger(from) && Number.isInteger(to);
  const dur = 500;
  let t0 = null, prevTxt = el.textContent;
  const step = (now) => {
    if (!el.isConnected) { el._tw = 0; return; }
    if (t0 === null) t0 = now;
    const p = Math.min(1, Math.max(0, (now - t0) / dur));
    const e = 1 - Math.pow(1 - p, 4);
    const v = from + (to - from) * e;
    const txt = money(p < 1 && ints ? Math.round(v) : (p < 1 ? round2(v) : to));
    if (txt !== prevTxt) { el.textContent = txt; prevTxt = txt; }
    if (p < 1) el._tw = requestAnimationFrame(step);
    else el._tw = 0;
  };
  el._tw = requestAnimationFrame(step);
}

function flash(el, up) {
  if (!el || reduceMotion()) return;
  el.classList.remove('flash-up', 'flash-down');
  requestAnimationFrame(() => el.classList.add(up ? 'flash-up' : 'flash-down'));
}

function animateDynamic(root, entering) {
  const rm = reduceMotion();
  root.querySelectorAll('[data-tw]').forEach((el) => {
    const k = el.dataset.tw, to = Number(el.dataset.v);
    const from = S.tweenPrev[k];
    S.tweenPrev[k] = to;
    if (rm) return;
    if (from === undefined) { if (el.dataset.count === '1' && to) tween(el, 0, to); }
    else if (Math.abs(from - to) > 0.004) { tween(el, from, to); flash(el.closest('[data-flash]') || el, to > from); }
  });
  root.querySelectorAll('[data-bar]').forEach((el) => {
    const k = el.dataset.bar, w = Math.max(0, Math.min(100, Number(el.dataset.w) || 0));
    const from = entering ? 0 : (S.barPrev[k] !== undefined ? S.barPrev[k] : 0);
    S.barPrev[k] = w;
    if (rm) { el.style.transform = `scaleX(${w / 100})`; return; }
    el.style.transform = `scaleX(${from / 100})`;
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transform = `scaleX(${w / 100})`; }));
  });
  root.querySelectorAll('[data-txk]').forEach((el) => {
    const k = el.dataset.txk;
    if (!entering && !rm && !S.seenTx.has(k)) el.classList.add('tx-new');
    S.seenTx.add(k);
  });
}

// ------------------------------------------------------------ Toast
let toastTimer = null, toastRaf = 0;
function toast(msg, action) {
  const t = $('#toast');
  if (!t) return;
  const warn = /ไม่สำเร็จ|ไม่ได้|ไม่ถูกต้อง|ไม่มีเน็ต|ค้าง|ผิดพลาด/.test(msg);
  const badge = h('span', { class: 'toast-ic', style: warn ? 'background:var(--amber);color:#111' : null, 'aria-hidden': 'true' });
  badge.innerHTML = warn
    ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 8v5M12 16.5h.01"/></svg>'
    : '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  t.replaceChildren(badge, h('span', null, msg));
  if (action) t.append(h('button', { type: 'button', onclick: () => { hideToast(); action.fn(); } }, action.label));
  clearTimeout(toastTimer);
  cancelAnimationFrame(toastRaf);
  t.hidden = false;
  t.classList.remove('show');
  if (reduceMotion()) t.classList.add('show');
  else toastRaf = requestAnimationFrame(() => { toastRaf = requestAnimationFrame(() => t.classList.add('show')); });
  toastTimer = setTimeout(hideToast, action ? 6000 : 3500);
}
function hideToast() {
  const t = $('#toast');
  if (!t) return;
  cancelAnimationFrame(toastRaf);
  t.classList.remove('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, reduceMotion() ? 0 : 250);
}

// ------------------------------------------------------------ Sun <-> Moon Reflex & Solar Flare
let orbitDist = 0, orbitRefs = null;
const moonReflexEl = () => $('.o-home .moon-reflex');

function applyOrbitAngles() {
  if (!orbitRefs || reduceMotion()) return;
  const d = orbitDist;
  orbitRefs.o1.style.rotate = (d * 0.34).toFixed(2) + 'deg';
  orbitRefs.o2.style.rotate = (d * 0.22).toFixed(2) + 'deg';
  orbitRefs.o3.style.rotate = (d * 0.14).toFixed(2) + 'deg';
  orbitRefs.o4.style.rotate = (d * 0.08).toFixed(2) + 'deg';
  orbitRefs.rays.style.rotate = (d * 0.17).toFixed(2) + 'deg';
  orbitRefs.plasma.style.rotate = (-d * 0.26).toFixed(2) + 'deg';
  orbitRefs.gran.style.rotate = (d * 0.21).toFixed(2) + 'deg';
  const mr = moonReflexEl();
  if (mr) {
    const w = 0.5 - 0.5 * Math.cos(d * 0.022);
    mr.style.opacity = (0.28 + 0.54 * w).toFixed(2);
    mr.style.scale = (0.94 + 0.18 * w).toFixed(3);
  }
}

function moonReflex() {
  if (reduceMotion()) return;
  const moon = $('.o-home .moon'), mr = moonReflexEl();
  if (moon && moon.animate) {
    moon.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(1.14)', offset: 0.32 },
      { transform: 'scale(.97)', offset: 0.72 },
      { transform: 'scale(1)' }
    ], { duration: 640, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
  if (mr && mr.animate) {
    mr.animate([
      { transform: 'scale(1)', opacity: .38 },
      { transform: 'scale(1.56)', opacity: 1, offset: 0.30 },
      { transform: 'scale(1)', opacity: .34 }
    ], { duration: 720, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
}

function sunMoonLink(dir) {
  if (reduceMotion() || !document.body.animate) return;
  const sunCore = $('#v-home .hero-sun .sun-core'), moon = $('.o-home .moon');
  if (!sunCore || !moon) return;
  const sr = sunCore.getBoundingClientRect(), mr = moon.getBoundingClientRect();
  if (sr.width === 0 || mr.width === 0 || mr.bottom < -30 || sr.top > window.innerHeight) return;
  const sx = sr.left + sr.width / 2, sy = sr.top + sr.height / 2;
  const mx = mr.left + mr.width / 2, my = mr.top + mr.height / 2;
  const up = dir === 'up';
  const x1 = up ? sx : mx, y1 = up ? sy : my;
  const x2 = up ? mx : sx, y2 = up ? my : sy;
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 24) return;
  const deg = Math.atan2(dy, dx) * 180 / Math.PI - 90;
  const beam = h('i', { class: 'sm-beam' + (up ? '' : ' down'), 'aria-hidden': 'true',
    style: `left:${(x1 - 1.75).toFixed(1)}px;top:${y1.toFixed(1)}px;height:${dist.toFixed(1)}px` });
  document.body.append(beam);
  const ba = beam.animate([
    { transform: `rotate(${deg.toFixed(1)}deg) scaleY(.05)`, opacity: 0 },
    { transform: `rotate(${deg.toFixed(1)}deg) scaleY(1)`, opacity: 1, offset: 0.24 },
    { transform: `rotate(${deg.toFixed(1)}deg) scaleY(1)`, opacity: .82, offset: 0.56 },
    { transform: `rotate(${deg.toFixed(1)}deg) scaleY(1)`, opacity: 0 }
  ], { duration: 760, easing: 'ease-out' });
  ba.onfinish = ba.oncancel = () => beam.remove();
  for (let i = 0; i < 3; i++) {
    const m = h('i', { class: 'sm-mote', 'aria-hidden': 'true', style: `left:${x1.toFixed(1)}px;top:${y1.toFixed(1)}px` });
    document.body.append(m);
    const ma = m.animate([
      { transform: 'translate3d(0, 0, 0) scale(.4)', opacity: 0 },
      { transform: `translate3d(${(dx * 0.45).toFixed(1)}px, ${(dy * 0.45).toFixed(1)}px, 0) scale(1.25)`, opacity: 1, offset: 0.42 },
      { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.3)`, opacity: 0 }
    ], { duration: 540 + i * 55, delay: i * 48, easing: 'ease-out' });
    ma.onfinish = ma.oncancel = () => m.remove();
  }
  setTimeout(() => {
    const ring = h('i', { class: 'sm-ring', 'aria-hidden': 'true', style: `left:${x2.toFixed(1)}px;top:${y2.toFixed(1)}px` });
    document.body.append(ring);
    const ra = ring.animate([
      { transform: 'scale(.38)', opacity: 0 },
      { transform: 'scale(.88)', opacity: .95, offset: 0.28 },
      { transform: 'scale(1.48)', opacity: 0 }
    ], { duration: 600, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    ra.onfinish = ra.oncancel = () => ring.remove();
    if (up) moonReflex();
    else { const hero = $('#v-home .sky-horizon') || $('#v-home .hero'); if (hero) solarFlare(hero, true); }
  }, 160);
}

function moonToSun() {
  if (reduceMotion()) return;
  buzz(6);
  moonReflex();
  sunMoonLink('down');
}

function solarFlare(hero, fromMoon) {
  if (reduceMotion() || !hero) return;
  const sun = hero.querySelector('.hero-sun');
  if (!sun) return;
  if (!fromMoon) buzz(6);
  const aura = sun.querySelector('.sun-aura'), rays = sun.querySelector('.sun-rays');
  const plasma = sun.querySelector('.sun-plasma'), core = sun.querySelector('.sun-core');
  if (aura && aura.animate) aura.animate([
    { transform: 'scale(1)' }, { transform: 'scale(1.34)', offset: 0.28 }, { transform: 'scale(1)' }
  ], { duration: 760, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  if (rays && rays.animate) rays.animate([
    { transform: 'rotate(0deg) scale(1)' },
    { transform: 'rotate(54deg) scale(1.18)', offset: 0.36 },
    { transform: 'rotate(90deg) scale(1)' }
  ], { duration: 820, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  if (plasma && plasma.animate) plasma.animate([
    { transform: 'rotate(0deg) scale(1)' },
    { transform: 'rotate(-56deg) scale(1.24)', offset: 0.36 },
    { transform: 'rotate(8deg) scale(.98)', offset: 0.76 },
    { transform: 'rotate(0deg) scale(1)' }
  ], { duration: 860, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  if (core && core.animate) core.animate([
    { transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.24 }, { transform: 'scale(.97)', offset: 0.62 }, { transform: 'scale(1)' }
  ], { duration: 580, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  for (let k = 0; k < 6; k++) {
    const sp = h('b', { class: 'sun-spark' });
    sun.append(sp);
    const ang = (k / 6) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
    const r0 = 18, r1 = 46 + Math.random() * 18;
    const anim = sp.animate([
      { transform: `translate3d(${(Math.cos(ang) * r0).toFixed(1)}px, ${(Math.sin(ang) * r0).toFixed(1)}px, 0) scale(.5)`, opacity: 0 },
      { transform: `translate3d(${(Math.cos(ang) * (r0 + (r1 - r0) * 0.45)).toFixed(1)}px, ${(Math.sin(ang) * (r0 + (r1 - r0) * 0.45)).toFixed(1)}px, 0) scale(1.15)`, opacity: 1, offset: 0.25 },
      { transform: `translate3d(${(Math.cos(ang) * r1).toFixed(1)}px, ${(Math.sin(ang) * r1).toFixed(1)}px, 0) scale(.2)`, opacity: 0 }
    ], { duration: 640 + k * 35, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    anim.onfinish = anim.oncancel = () => sp.remove();
  }
  if (!fromMoon) sunMoonLink('up');
}

// ------------------------------------------------------------ Black Hole Gargantua & Dock
let bursting = false;
function bhReflex(kind = 'soft') {
  if (reduceMotion() || bursting || sheetOpen()) return;
  const fab = $('#btn-add');
  if (!fab || fab.hidden) return;
  const tap = kind === 'tap';
  const wave = fab.querySelector('.bh-wave');
  if (wave && wave.animate) {
    wave.animate([
      { transform: `scale(${tap ? 1.38 : 1.24})`, opacity: 0 },
      { transform: `scale(${tap ? .86 : .82})`, opacity: tap ? .92 : .58, offset: 0.24 },
      { transform: `scale(${tap ? .22 : .32})`, opacity: 0 }
    ], { duration: tap ? 340 : 400, easing: 'cubic-bezier(.42, 0, .86, .34)' });
  }
  const glow = fab.querySelector('.bh-glow');
  if (glow && glow.animate) {
    glow.animate([
      { transform: 'scale(1)' },
      { transform: `scale(${tap ? 1.28 : 1.16})`, offset: 0.34 },
      { transform: 'scale(1)' }
    ], { duration: tap ? 320 : 360, easing: 'ease-out' });
  }
  const reflex = $('#tabs .dock-reflex');
  if (reflex && reflex.animate && !S.swallow) {
    reflex.animate([
      { transform: 'scaleX(1)', opacity: tap ? .6 : .5 },
      { transform: `scaleX(${tap ? 1.44 : 1.24})`, opacity: tap ? 1 : .86, offset: 0.32 },
      { transform: 'scaleX(1)', opacity: .56 }
    ], { duration: tap ? 300 : 360, easing: 'ease-out' });
  }
  if (tap && !S.swallow) {
    const tabs = $('#tabs');
    if (tabs && !tabs.hidden && tabs.animate) {
      tabs.animate([
        { transform: 'none' },
        { transform: 'scale(1.015, .985)', offset: 0.42 },
        { transform: 'none' }
      ], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
  }
}

function fabPop() {
  const fab = $('#btn-add');
  if (fab && fab.animate && !reduceMotion()) fab.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
  bhReflex('soft');
}

function starBurst(cx, cy, dir) {
  if (reduceMotion() || !document.body.animate) return;
  const N = 9, out = dir === 'out', dur = out ? 820 : 380;
  const W = document.documentElement.clientWidth, H = window.innerHeight;
  const layer = h('div', { class: 'fab-stars', 'aria-hidden': 'true' });
  document.body.append(layer);
  let left = N;
  for (let i = 0; i < N; i++) {
    const ang = (190 + (160 / (N - 1)) * i + (Math.random() - 0.5) * 14) * Math.PI / 180;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const toEdge = Math.min(ux < 0 ? cx / -ux : (W - cx) / Math.max(ux, 1e-3), uy < 0 ? cy / -uy : (H - cy) / Math.max(uy, 1e-3));
    const dist = toEdge * (0.92 + Math.random() * 0.1), size = i % 3 === 0 ? 28 : 14 + Math.random() * 6;
    const dx = ux * dist, dy = uy * dist;
    const st = h('i', { class: i % 3 === 0 ? 'spark' : 'dot', style: `left:${cx - size / 2}px;top:${cy - size / 2}px;width:${size}px;height:${size}px` });
    layer.append(st);
    const far = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.6) rotate(${out ? 90 : -90}deg)`;
    const near = 'translate3d(0, 0, 0) scale(.3) rotate(0deg)';
    const a = st.animate(out
      ? [{ transform: near, opacity: 0 }, { opacity: 1, offset: 0.18 }, { transform: `translate3d(${(dx * 0.8).toFixed(1)}px, ${(dy * 0.8).toFixed(1)}px, 0) scale(1) rotate(60deg)`, opacity: 1, offset: 0.6 }, { transform: far, opacity: 0 }]
      : [{ transform: far, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: near, opacity: 0.2 }],
    { duration: dur + i * 18, delay: out ? i * 14 : 0, easing: out ? 'cubic-bezier(.15, .8, .3, 1)' : 'cubic-bezier(.5, 0, .9, .4)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => { if (--left === 0) layer.remove(); };
  }
}

const SWALLOW_MS = 380;
function swallowSparks(tr, cx, cy) {
  if (reduceMotion() || !document.body.animate) return;
  const N = 8;
  const layer = h('div', { class: 'fab-stars', 'aria-hidden': 'true' });
  document.body.append(layer);
  let left = N;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const sx = tr.left + 12 + t * (tr.width - 24);
    const sy = tr.top + 10 + Math.random() * (tr.height - 20);
    const dx = cx - sx, dy = cy - sy;
    const size = i % 3 === 0 ? 7 : 4.5 + Math.random() * 2.5;
    const bend = (i % 2 === 0 ? -1 : 1) * (10 + Math.abs(t - 0.5) * 18);
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const sp = h('i', { class: i % 3 === 0 ? 'spark' : 'dot', style: `left:${sx - size / 2}px;top:${sy - size / 2}px;width:${size}px;height:${size}px` });
    layer.append(sp);
    const a = sp.animate([
      { transform: `translate3d(0, 0, 0) rotate(${ang.toFixed(1)}deg) scale(.6)`, opacity: 0 },
      { transform: `translate3d(${(dx * 0.35).toFixed(1)}px, ${(dy * 0.35 + bend).toFixed(1)}px, 0) rotate(${(ang - 12).toFixed(1)}deg) scale(1.6, .65)`, opacity: 1, offset: 0.38 },
      { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${(ang - 24).toFixed(1)}deg) scale(.3)`, opacity: 0 }
    ], { duration: Math.round(SWALLOW_MS * 0.85), delay: Math.round(Math.abs(t - 0.5) * 70), easing: 'cubic-bezier(.55, 0, .92, .38)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => { if (--left === 0) layer.remove(); };
  }
}

function swallowTabs(cx, cy) {
  const tabs = $('#tabs');
  if (!tabs || tabs.hidden || !tabs.animate) return;
  const tr = tabs.getBoundingClientRect();
  const ox = Math.max(0, Math.min(tr.width, cx - tr.left));
  const dx = cx - (tr.left + ox), dy = cy - (tr.top + tr.height / 2);
  S.swallowTo = { dx, dy, ox };
  if (S.swallow) { S.swallow.cancel(); S.swallow = null; }
  if (S.swallowKids) { S.swallowKids.forEach((a) => a.cancel()); S.swallowKids = null; }
  tabs.style.transformOrigin = `${ox.toFixed(1)}px 50%`;
  document.body.classList.add('via-fab');
  S.swallow = tabs.animate([
    { transform: 'translate3d(0, 0, 0) scale(1, 1)', opacity: 1 },
    { transform: `translate3d(${(dx * 0.4).toFixed(1)}px, ${(dy + 2).toFixed(1)}px, 0) scale(.75, .55)`, opacity: .95, offset: 0.35 },
    { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.04, .02)`, opacity: 0 }
  ], { duration: SWALLOW_MS, easing: 'cubic-bezier(.52, .02, .92, .38)', fill: 'forwards' });
  const kids = [];
  tabs.querySelectorAll('.tab').forEach((el, idx) => {
    const er = el.getBoundingClientRect();
    const tx = cx - (er.left + er.width / 2);
    kids.push(el.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate3d(${(tx * 0.45).toFixed(1)}px, -4px, 0) scale(.65)`, opacity: 0 }
    ], { duration: Math.max(180, SWALLOW_MS - idx * 30), easing: 'cubic-bezier(.55, 0, .9, .4)', fill: 'forwards' }));
  });
  S.swallowKids = kids;
  swallowSparks(tr, cx, cy);
}

function spitTabs() {
  const tabs = $('#tabs'), a = S.swallow, kids = S.swallowKids, to = S.swallowTo;
  S.swallow = null;
  S.swallowKids = null;
  document.body.classList.remove('via-fab');
  if (a) a.cancel();
  if (kids) kids.forEach((k) => k.cancel());
  if (!tabs || !to || reduceMotion()) { if (tabs) tabs.style.transformOrigin = ''; return; }
  tabs.style.transformOrigin = `${(to.ox || 0).toFixed(1)}px 50%`;
  const out = tabs.animate([
    { transform: `translate3d(${to.dx.toFixed(1)}px, ${to.dy.toFixed(1)}px, 0) scale(.04, .02)`, opacity: 0 },
    { transform: `translate3d(${(to.dx * 0.3).toFixed(1)}px, ${(to.dy - 3).toFixed(1)}px, 0) scale(1.04, .96)`, opacity: 1, offset: 0.72 },
    { transform: 'none', opacity: 1 }
  ], { duration: 400, easing: 'cubic-bezier(.18, .88, .28, 1.06)' });
  out.onfinish = out.oncancel = () => { tabs.style.transformOrigin = ''; };
  const glow = $('#btn-add .bh-glow');
  if (glow && glow.animate) glow.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.36)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' });
  fabPop();
}

// ------------------------------------------------------------ SaveFX (3 types)
function saveFx(type) {
  return new Promise((resolve) => {
    const disp = $('#amount-display'), sheet = $('#sheet');
    const amtEl = disp && disp.querySelector('.amt'), cur = disp && disp.querySelector('small');
    if (reduceMotion() || !amtEl || !cur || !document.body.animate) { resolve(); return; }
    S.fxBusy = true;
    sheet.classList.add('saving');
    const layer = h('div', { class: 'fx-layer', 'aria-hidden': 'true' });
    document.body.append(layer);
    const cs = getComputedStyle(amtEl), color = cs.color;
    amtEl.replaceChildren(...[...amtEl.textContent].map((ch) => h('span', null, ch)));
    const fontOf = (el) => { const c = getComputedStyle(el); return `font-family:${c.fontFamily};font-size:${c.fontSize};font-weight:${c.fontWeight};letter-spacing:${c.letterSpacing};opacity:${c.opacity}`; };
    const RECT = new Map([cur, ...amtEl.children].map((el) => [el, el.getBoundingClientRect()]));
    const FONT = new Map([[cur, fontOf(cur)], [amtEl, fontOf(amtEl)]]);
    const SEGC = [...sheet.querySelectorAll('.seg button')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const AMTC = (() => { const r = amtEl.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })();
    const mkClone = (el, font, parent, ox, oy) => {
      const r = RECT.get(el) || el.getBoundingClientRect();
      const c = h('span', { class: 'fx-ch num', style: `left:${r.left - (ox || 0)}px;top:${r.top - (oy || 0)}px;width:${r.width}px;height:${r.height}px;${font};color:${color}` }, el.textContent);
      (parent || layer).append(c);
      return { el: c, r, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const pop = (el, delay) => el && el.animate([{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: 0.3 }, { transform: 'scale(1.08)', offset: 0.65 }, { transform: 'scale(1)' }],
      { duration: 320, delay, easing: 'ease-out' });
    const segBtn = (i) => sheet.querySelectorAll('.seg button')[i];
    const FX = 460;
    let total;

    const seg = sheet.querySelector('.seg'), thumb = seg && seg.querySelector('.seg-thumb');
    if (seg && thumb) {
      const sr = seg.getBoundingClientRect(), tr = thumb.getBoundingClientRect();
      const flood = h('span', { class: 'seg-flood', 'aria-hidden': 'true' });
      thumb.after(flood);
      const sx = Math.max(0.05, tr.width / Math.max(1, sr.width - 6));
      const ox = (tr.left - sr.left - 3 + tr.width / 2) - (sr.width - 6) / 2;
      flood.animate([
        { transform: `translate3d(${ox.toFixed(1)}px, 0, 0) scaleX(${sx.toFixed(3)})`, opacity: 0.7 },
        { transform: 'translate3d(0, 0, 0) scaleX(1)', opacity: 1 }
      ], { duration: FX, easing: 'cubic-bezier(.3, 0, .2, 1)', fill: 'forwards' });
      seg.classList.add('flood');
      seg.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)', offset: 0.8 }, { transform: 'scale(1)' }], { duration: FX + 80, easing: 'ease-out' });
    }

    if (type === 'Income') {
      const baht = mkClone(cur, FONT.get(cur));
      const digits = [...amtEl.children].map((sp) => mkClone(sp, FONT.get(amtEl)));
      disp.style.visibility = 'hidden';
      const T = SEGC[1];
      const wrap = h('span', { class: 'fx-wrap', style: 'left:0;top:0' });
      layer.append(wrap); wrap.append(baht.el);
      const FLY = 200;
      wrap.animate([
        { transform: 'translate3d(0, 0, 0)' },
        { transform: `translate3d(${((T.x - baht.x) * 0.55).toFixed(1)}px, ${((T.y - baht.y) * 0.55 - 26).toFixed(1)}px, 0)`, offset: 0.55 },
        { transform: `translate3d(${(T.x - baht.x).toFixed(1)}px, ${(T.y - baht.y).toFixed(1)}px, 0)` }
      ], { duration: FLY, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'forwards' });
      baht.el.animate([{ scale: '1' }, { scale: '.85', offset: 0.55 }, { scale: '.72' }], { duration: FLY, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'forwards' });
      const SUCK = 160, step = Math.min(35, (FX - FLY + 40 - SUCK - 20) / Math.max(1, digits.length - 1));
      const arrive = digits.map((d, i) => FLY - 40 + i * step + SUCK);
      digits.forEach((d, i) => d.el.animate([
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        { transform: `translate3d(${(T.x - d.x).toFixed(1)}px, ${(T.y - d.y).toFixed(1)}px, 0) scale(.12)`, opacity: 0.2 }
      ], { duration: SUCK, delay: FLY - 40 + i * step, easing: 'cubic-bezier(.55, 0, .85, .35)', fill: 'forwards' }));
      const END = Math.max(FX, arrive[arrive.length - 1] + 40);
      const bites = [{ offset: 0, transform: 'scale(1)' }, { offset: Math.min(0.9, (FLY - 40) / END), transform: 'scale(1)' }];
      arrive.forEach((t) => {
        bites.push({ offset: Math.min(0.96, (t - 30) / END), transform: 'scale(1.32) rotate(-8deg)' });
        bites.push({ offset: Math.min(0.98, (t + 40) / END), transform: 'scale(1.02)' });
      });
      bites.push({ offset: 1, transform: 'scale(0.1)', opacity: 0 });
      bites.sort((a, b) => a.offset - b.offset).forEach((k, i, arr) => { if (i && k.offset <= arr[i - 1].offset) k.offset = Math.min(1, arr[i - 1].offset + 0.001); });
      baht.el.animate(bites, { duration: END, fill: 'forwards' });
      pop(segBtn(1), END - 200);
      total = END;
    } else if (type === 'Transfer') {
      const C = AMTC;
      const wrap = h('span', { class: 'fx-wrap', style: `left:${C.x}px;top:${C.y}px` });
      layer.append(wrap);
      const chars = [cur, ...amtEl.children].map((el) => mkClone(el, FONT.get(el === cur ? cur : amtEl), wrap, C.x, C.y));
      disp.style.visibility = 'hidden';
      const n = chars.length, R = Math.max(54, n * 11);
      chars.forEach((c, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const tx = Math.cos(a) * R - (c.x - C.x), ty = Math.sin(a) * R - (c.y - C.y);
        c.el.animate([
          { transform: 'none' },
          { transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${(a * 180 / Math.PI + 90).toFixed(0)}deg) scale(.62)`, offset: 0.5 },
          { transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${(a * 180 / Math.PI + 90).toFixed(0)}deg) scale(.62)` }
        ], { duration: FX, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'forwards' });
      });
      const T = SEGC[2];
      wrap.animate([
        { transform: 'rotate(0deg) scale(1)', opacity: 1, easing: 'cubic-bezier(.2, 0, .3, 1)' },
        { transform: 'rotate(260deg) scale(1)', opacity: 1, offset: 0.52, easing: 'cubic-bezier(.6, 0, .9, .4)' },
        { transform: `translate3d(${(T.x - C.x).toFixed(1)}px, ${(T.y - C.y).toFixed(1)}px, 0) rotate(760deg) scale(.04)`, opacity: 0.5 }
      ], { duration: FX, fill: 'forwards' });
      pop(segBtn(2), FX - 200);
      total = FX;
    } else {
      const T = SEGC[0];
      const chars = [cur, ...amtEl.children].map((el) => mkClone(el, FONT.get(el === cur ? cur : amtEl)));
      disp.style.visibility = 'hidden';
      const STAG = Math.min(25, 120 / Math.max(1, chars.length - 1)), MAXD = 30, MAXDUR = FX - 46 - (chars.length - 1) * STAG;
      chars.forEach((c, i) => {
        c.el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0, -4px, 0) scale(.55)' }],
          { duration: 200, delay: i * STAG, easing: 'ease-in', fill: 'forwards' });
        const spawn = () => {
          const frag = document.createDocumentFragment();
          const parts = c.r.width < 14 ? 3 : 5;
          for (let k = 0; k < parts; k++) {
            const sx = c.r.left + Math.random() * c.r.width, sy = c.r.top + c.r.height * (0.2 + Math.random() * 0.65);
            const sz = 3 + Math.random() * 3.5;
            const dot = h('i', { class: 'fx-dot', style: `left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px;width:${sz.toFixed(1)}px;height:${sz.toFixed(1)}px;background:${color}` });
            frag.append(dot);
            const dx = T.x - sx, dy = T.y - sy;
            const mx = dx * 0.35 + (Math.random() - 0.5) * 70, my = dy * 0.35 - 24 - Math.random() * 46;
            dot.animate([
              { transform: 'translate3d(0, 0, 0) scale(.6)', opacity: 0 },
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1, offset: 0.08 },
              { transform: `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0) scale(1.1)`, opacity: 0.95, offset: 0.48 },
              { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.3)`, opacity: 0.25 }
            ], { duration: MAXDUR * (0.82 + Math.random() * 0.18), delay: Math.random() * MAXD, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'forwards' });
          }
          layer.append(frag);
        };
        setTimeout(spawn, 16 + i * STAG);
      });
      pop(segBtn(0), FX - 200);
      total = FX;
    }
    buzz(8);
    const done = () => { if (!S.fxBusy) return; S.fxBusy = false; layer.remove(); sheet.classList.remove('saving'); resolve(); };
    setTimeout(done, Math.min(total, 1300));
  });
}

// ------------------------------------------------------------ Wallet Card Flip & Mini Sparkles
function cardFlip(sum) {
  if (!sum || reduceMotion() || !sum.animate) return;
  buzz(6);
  sum.animate([
    { transform: 'perspective(680px) rotateX(0deg) scale(1)' },
    { transform: 'perspective(680px) rotateX(-8deg) scale(1.015)', offset: 0.32 },
    { transform: 'perspective(680px) rotateX(2deg) scale(.996)', offset: 0.72 },
    { transform: 'perspective(680px) rotateX(0deg) scale(1)' }
  ], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  sum.classList.remove('flip');
  requestAnimationFrame(() => sum.classList.add('flip'));
  setTimeout(() => sum.classList.remove('flip'), 520);
}

function miniSparkle(el) {
  if (!el || reduceMotion() || !document.body.animate) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const layer = h('div', { class: 'mini-sparks', 'aria-hidden': 'true' });
  document.body.append(layer);
  const N = 6;
  let left = N;
  for (let i = 0; i < N; i++) {
    const ang = ((360 / N) * i - 30 + (Math.random() - 0.5) * 20) * Math.PI / 180;
    const dist = 26 + Math.random() * 20, sz = 10 + (i % 2) * 5;
    const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
    const st = h('i', { style: `left:${(cx - sz / 2).toFixed(1)}px;top:${(cy - sz / 2).toFixed(1)}px;width:${sz}px;height:${sz}px` });
    layer.append(st);
    const a = st.animate([
      { transform: 'translate3d(0, 0, 0) scale(.5) rotate(0deg)', opacity: 0 },
      { opacity: 1, offset: 0.22 },
      { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(1) rotate(90deg)`, opacity: 0 }
    ], { duration: 540 + i * 24, delay: i * 16, easing: 'cubic-bezier(.15, .8, .3, 1)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => { if (--left === 0) layer.remove(); };
  }
}
