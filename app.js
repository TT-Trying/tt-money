'use strict';
/* TT Money: หน้าแอพ (PWA) คุยกับ Apps Script API
 *
 * หลักการ "ลื่นแบบ realtime":
 *  - Optimistic UI: จด/แก้/ลบแล้วเห็นผลทันที (ยอดเงิน, สรุปเดือน, รายการ) ไม่ต้องรอ server
 *    ทุกการเปลี่ยนแปลงเป็น "op" ที่ซ้อนอยู่บนข้อมูลจาก server จนกว่า server จะยืนยันและดึงข้อมูลใหม่มาแล้ว
 *  - Stale-while-revalidate: โชว์ของที่ cache ไว้ก่อนเสมอ แล้วค่อยอัปเดตเบื้องหลัง
 *  - Polling: ดึงข้อมูลใหม่ทุก 60 วิ ตอนเปิดแอพอยู่ (แก้ใน Google Sheet ตรง ๆ ก็เห็นเอง)
 */

const APP_VERSION = '2.14.0';
const TYPE_LABEL = { Expense: 'รายจ่าย', Income: 'รายรับ', Transfer: 'โอนย้าย' };
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const RENT_CATEGORY = 'ค่าห้องรายเดือน';
const VIEWS = ['home', 'list', 'wallets'];
const POLL_MS = 60000;          // ดึงข้อมูลใหม่อัตโนมัติทุก 60 วิ (เฉพาะตอนเปิดแอพอยู่)
const MAX_CACHED_LISTS = 4;

// ------------------------------------------------------------ storage (ทนกรณี localStorage ใช้ไม่ได้)
const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      if (!v) return d;
      const p = JSON.parse(v);
      return p == null ? d : p;
    } catch (e) { return d; }
  },
  set(k, v) {
    const raw = JSON.stringify(v);
    try { localStorage.setItem(k, raw); return true; } catch (e) {
      if (k === 'ttm_queue' || k === 'ttm_cfg') {
        try { localStorage.removeItem('ttm_hist'); localStorage.removeItem('ttm_lists'); localStorage.setItem(k, raw); return true; } catch (e2) { /* ignore */ }
      }
      return false;
    }
  },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
};
const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const readBootCache = () => {
  const b = LS.get('ttm_boot', null);
  return isPlainObj(b) && Array.isArray(b.wallets) ? b : null;
};
const readQueueCache = () => {
  const q = LS.get('ttm_queue', []);
  return Array.isArray(q) ? q.filter((b) => isPlainObj(b) && typeof b.clientId === 'string' && Array.isArray(b.items)) : [];
};
const readHistCache = () => {
  const h = LS.get('ttm_hist', null);
  return isPlainObj(h) && isPlainObj(h.months) ? h : null;
};
const clone = (o) => (o == null ? o : (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o))));
const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const HAS_SCROLL_TL = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: scroll()'));
const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms || 10); } catch (e) { /* ignore */ } };

const S = {
  cfg: LS.get('ttm_cfg', null),          // { url, token }
  server: readBootCache(),               // ผล bootstrap ล่าสุดจาก server (ใช้ตอนออฟไลน์)
  serverEpoch: 0,
  lists: {},                             // { 'YYYY-MM': { data, epoch } } cache รายการรายเดือน
  listErr: {},
  queue: readQueueCache(),               // รายการที่ยังส่งไม่ได้ (ออฟไลน์)
  ops: [],                               // การเปลี่ยนแปลงที่ยังไม่สะท้อนในข้อมูล server
  epoch: 0,                              // นับเพิ่มทุกครั้งที่ server ยืนยัน op
  boot: null,                            // = server + ops (สิ่งที่โชว์จริง)
  list: null,
  view: 'home',
  month: null,
  form: null,
  sending: 0,
  refreshing: false,
  lastRefresh: 0,
  lastTry: 0,
  installEvt: null,
  navDir: 'up',
  rendered: '',
  lastKey: '',
  deferRender: false,
  seenTx: new Set(),
  tweenPrev: {},
  barPrev: {},
  segPrev: null,
  tabPrev: -1,
  sheetFx: null,
  hideBal: !!LS.get('ttm_hide', false),
  bhWarp: !!LS.get('ttm_bh_warp', false),
  typeFilter: 'all',
  homeMonthMode: 'Expense',
  walletFilter: '',
  catFilter: '',
  openWallets: new Set(),  // กระเป๋าที่กางอยู่ (คงไว้หลังรีเฟรช)
  drafts: {},              // ค่าที่พิมพ์ค้างในหน้ากระเป๋า (ไม่หายเมื่อหน้ารีเฟรชเอง)
  notBill: Array.isArray(LS.get('ttm_notbill', [])) ? LS.get('ttm_notbill', []).filter((k) => typeof k === 'string') : [],   // key รายการที่เจ้าของกด "ไม่ใช่บิล" (เก็บในเครื่องนี้)
  hist: readHistCache(),   // ประวัติ 12 เดือนย้อนหลัง (แบบย่อ) ให้ insight.js เรียนรู้ { cur, at, months: { 'YYYY-MM': [แถวย่อ] } }
  viewKey: {}, derivedSig: '', presetsLocal: null, presetsSaving: 0,
  q: '', searchScope: 'month', searchNear: 0, flipWallet: null, celebrateWallet: null,
  closeWatcher: null, ignorePop: false, popPending: false, sheetPrevFocus: null
};
if (S.cfg && (!isPlainObj(S.cfg) || typeof S.cfg.url !== 'string' || typeof S.cfg.token !== 'string')) S.cfg = null;
const cachedLists = LS.get('ttm_lists', {});
if (isPlainObj(cachedLists)) {
  for (const [m, data] of Object.entries(cachedLists)) if (isPlainObj(data) && Array.isArray(data.items)) S.lists[m] = { data, epoch: 0 };
}

// ------------------------------------------------------------ helpers
const $ = (s) => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const pad = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round(n * 100) / 100;
const NF_MONEY = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (n) => { const v = Number(n || 0); return NF_MONEY.format(Number.isFinite(v) ? v : 0); };
const normDT = (s) => String(s || '').replace('T', ' ').slice(0, 16);
const hhmm = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function nowLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function curMonth() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function monthLabel(m) { const [y, mo] = m.split('-'); return `${TH_MONTHS[+mo - 1]} ${y}`; }
function shiftMonth(m, k) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function dayLabel(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const today = new Date(); const yst = new Date(); yst.setDate(today.getDate() - 1);
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(dt, today)) return 'วันนี้';
  if (same(dt, yst)) return 'เมื่อวาน';
  return `${TH_DAYS[dt.getDay()]} ${d} ${TH_MONTHS[m - 1]}`;
}
function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
const wallets = () => (S.boot && S.boot.wallets) || [];
const walletNames = () => wallets().map((w) => w.name);

// ------------------------------------------------------------ API
const RETRYABLE_ERR_RE = /Could not obtain lock|timed out|Service invoked too many|Internal error|เซิร์ฟเวอร์กำลังยุ่ง/i;
class ApiError extends Error { constructor(msg, offline) { super(msg); this.offline = !!offline; } }
async function api(action, args, cfgOverride) {
  const cfg = cfgOverride || S.cfg;
  if (!cfg) throw new ApiError('ยังไม่ได้ตั้งค่าการเชื่อมต่อ');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 25000);
  let res;
  try {
    res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // ไม่ทำให้เกิด CORS preflight
      body: JSON.stringify({ token: cfg.token, action, args: args || {} }),
      signal: ac.signal
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new ApiError('เชื่อมต่อช้าเกินไป ลองใหม่อีกครั้ง', true);
    throw new ApiError('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่', true);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ApiError(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (${res.status})`, res.status >= 500 || res.status === 429 || res.status === 408);
  let body;
  try { body = await res.json(); } catch (e) { throw new ApiError('อ่านคำตอบไม่ได้ ตรวจว่า URL ลงท้ายด้วย /exec และ Deploy แบบ Anyone', true); }
  if (!isPlainObj(body)) throw new ApiError('คำตอบจากเซิร์ฟเวอร์ไม่ถูกต้อง', true);
  if (!body.ok) {
    const errText = String(body.error || 'เกิดข้อผิดพลาด');
    const retryable = !!body.retryable || RETRYABLE_ERR_RE.test(errText);
    throw new ApiError(errText === 'unauthorized' ? 'Token ไม่ถูกต้อง แก้ได้ที่หน้ากระเป๋า > ตั้งค่าการเชื่อมต่อ' : errText, retryable);
  }
  return body.data;
}

// ------------------------------------------------------------ optimistic ops
// op = { kind: 'add', items } | { kind: 'delete', tx } | { kind: 'update', before, after }
// op.confirmed = epoch ตอน server ยืนยัน (0 = ยังไม่ยืนยัน)
// snapshot ที่ดึงมาตอน epoch E มี op ที่ confirmed <= E อยู่แล้ว ไม่ต้องซ้อนซ้ำ
function localTx(item, key, i) {
  return { ...item, id: `tmp-${key}-${i}`, source: 'app', pending: true, dateTime: normDT(item.dateTime) };
}
const txKey = (t) => `${t.type}|${Number(t.amount)}|${normDT(t.dateTime)}|${t.note || ''}|${t.category || ''}`;
const liveOps = (epoch) => S.ops.filter((o) => !(o.confirmed && o.confirmed <= epoch));
function eachTx(op, fn) {
  if (op.kind === 'add') op.items.forEach((t) => fn(t, 1));
  else if (op.kind === 'delete') fn(op.tx, -1);
  else if (op.kind === 'update') { fn(op.before, -1); fn(op.after, 1); }
}
function upsertTx(arr, t, sign, cap) {
  const out = (arr || []).filter((x) => x.id !== t.id);
  if (sign < 0) return out;
  const k = normDT(t.dateTime);
  if (cap && out.length >= cap && k < normDT(out[out.length - 1].dateTime)) return out;   // เก่ากว่ารายการล่าสุดที่โชว์
  let i = out.findIndex((x) => normDT(x.dateTime) <= k);
  if (i < 0) i = out.length;
  out.splice(i, 0, t);
  return out;
}
function txIntoBoot(b, t, sign) {
  const ymd = normDT(t.dateTime).slice(0, 10);
  const amt = Number(t.amount) || 0;
  if (!b.startDate || ymd >= b.startDate) {
    const adj = (name, d) => {
      const w = (b.wallets || []).find((x) => x.name === name);
      if (!w) return;
      w.balance = round2(Number(w.balance || 0) + d);
      if (w.counted !== null && w.counted !== undefined && w.counted !== '') w.difference = round2(Number(w.counted) - w.balance);
    };
    if (t.type === 'Expense') adj(t.wallet, -amt * sign);
    else if (t.type === 'Income') adj(t.wallet, amt * sign);
    else if (t.type === 'Transfer') { adj(t.wallet, -amt * sign); adj(t.toWallet, amt * sign); }
  }
  const sm = b.summary;
  if (sm && ymd.slice(0, 7) === sm.month) {
    if (t.type === 'Expense') {
      const v = share(t) * sign;
      sm.expenseTotal = round2(Number(sm.expenseTotal || 0) + v);
      let c = sm.expenseByCategory.find((x) => x.category === t.category);
      if (!c) { c = { category: t.category, amount: 0 }; sm.expenseByCategory.push(c); }
      c.amount = round2(c.amount + v);
      sm.expenseByCategory = sm.expenseByCategory.filter((x) => x.amount > 0.004).sort((a, z) => z.amount - a.amount);
    } else if (t.type === 'Income') {
      const v = amt * sign;
      sm.incomeTotal = round2(Number(sm.incomeTotal || 0) + v);
      if (Array.isArray(sm.incomeByCategory)) {
        let c = sm.incomeByCategory.find((x) => x.category === t.category);
        if (!c) { c = { category: t.category, amount: 0 }; sm.incomeByCategory.push(c); }
        c.amount = round2(c.amount + v);
        sm.incomeByCategory = sm.incomeByCategory.filter((x) => x.amount > 0.004).sort((a, z) => z.amount - a.amount);
      }
    }
  }
  b.recent = upsertTx(b.recent, t, sign, 8);
}
function txIntoList(d, month, t, sign) {
  if (normDT(t.dateTime).slice(0, 7) !== month) return;
  d.items = upsertTx(d.items, t, sign);
}
function derive() {
  if (S.server) {
    const b = clone(S.server);
    if (S.presetsLocal) b.presets = clone(S.presetsLocal);   // ปุ่มจดเร็วที่เพิ่งแก้ (รอ server ยืนยัน)
    for (const op of liveOps(S.serverEpoch)) eachTx(op, (t, s) => txIntoBoot(b, t, s));
    S.boot = b;
  } else S.boot = null;
}
function deriveListFor(m) {
  const L = S.lists[m];
  if (!L) return null;
  const d = clone(L.data) || {};
  d.items = d.items || [];
  for (const op of liveOps(L.epoch)) eachTx(op, (t, s) => txIntoList(d, m, t, s));
  return { ...d, month: m };
}
function confirmOp(op) {
  op.confirmed = ++S.epoch;
  const cm = curMonth();
  eachTx(op, (t) => {
    t.pending = false; t.queued = false;
    const m = normDT(t.dateTime).slice(0, 7);
    if (S.hist && m && m < cm && !S.lists[m]) S.hist.at = 0;   // แก้เดือนเก่าที่ไม่ได้เปิด: ให้โหลดประวัติรอบหน้าใหม่
  });
}
function dropOp(op) { S.ops = S.ops.filter((o) => o !== op); }
// หลังได้ bootstrap ใหม่: ทิ้ง op ที่ server มีแล้ว (list ที่ cache ไว้เก่ากว่านั้น ให้ "อบ" op ลงไปเลยจะได้ไม่หาย)
function pruneOps() {
  const keep = [];
  const busyList = Object.keys(listLoading).length > 0 || !!rangeLoading;
  for (const op of S.ops) {
    if (!busyList && op.confirmed && op.confirmed <= S.serverEpoch) {
      for (const [m, L] of Object.entries(S.lists)) {
        if (L.epoch < op.confirmed) { L.data = clone(L.data) || {}; L.dirty = true; eachTx(op, (t, s) => txIntoList(L.data, m, { ...t, pending: false }, s)); }
      }
    } else keep.push(op);
  }
  S.ops = keep;
}
function addOpFromBatch(batch, queued) {
  const op = { kind: 'add', key: batch.clientId, items: batch.items.map((it, i) => localTx(it, batch.clientId, i)), confirmed: 0 };
  if (queued) op.items.forEach((t) => { t.queued = true; });
  S.ops.push(op);
  return op;
}
S.queue.forEach((b) => addOpFromBatch(b, true));

// ------------------------------------------------------------ sync
function updateSync() {
  const el = $('#sync');
  let state = 'ok', text = '';
  if (!S.cfg) { el.textContent = ''; el.dataset.state = ''; return; }
  if (!navigator.onLine) { state = 'off'; text = 'ออฟไลน์'; }
  else if (S.sending) { state = 'busy'; text = 'กำลังบันทึก…'; }
  else if (S.refreshing) { state = 'busy'; text = 'กำลังซิงค์…'; }
  else if (S.lastRefresh) text = 'ล่าสุด ' + hhmm(S.lastRefresh);
  if (S.queue.length) { if (state !== 'off') state = 'pending'; text += (text ? ' · ' : '') + `รอส่ง ${S.queue.length}`; }
  el.dataset.state = state;
  el.textContent = text;
  $('#btn-refresh').classList.toggle('spin', !!S.refreshing);
}

let refreshP = null, refreshAgain = false;
function refresh(silent) {
  if (!S.cfg) return Promise.resolve();
  if (refreshP) { refreshAgain = true; return refreshP; }
  refreshP = (async () => {
    S.refreshing = true; updateSync();
    do {
      refreshAgain = false;
      const ep = S.epoch;
      S.lastTry = Date.now();
      try {
        const boot = await api('bootstrap');
        if (boot && typeof boot === 'object') delete boot.now;   // now เปลี่ยนทุกนาที: ตัดออกก่อนเทียบ ไม่งั้น view cache + ML พังทุก 60 วิ
        const changed = !S.server || JSON.stringify(boot) !== JSON.stringify(S.server);
        if (changed) { S.server = boot; LS.set('ttm_boot', boot); }
        if (S.presetsLocal && !S.presetsSaving && samePresets(boot.presets, S.presetsLocal)) S.presetsLocal = null;   // server มีปุ่มจดเร็วชุดใหม่แล้ว
        S.serverEpoch = ep; S.lastRefresh = Date.now();
        pruneOps();
        if (S.epoch !== ep && S.sending === 0) refreshAgain = true;   // มี op ยืนยันระหว่างโหลด: ดึงซ้ำอีกรอบให้ snapshot ทันกัน
      } catch (e) {
        if (!silent) toast(e.message);
      }
    } while (refreshAgain);
    S.refreshing = false; refreshP = null;
    updateSync();
    render({ bg: true });
    if (S.view === 'list' && S.month) loadList(S.month, true);
    else if (!S.lists[curMonth()] || S.lists[curMonth()].dirty) loadList(curMonth(), true);   // เตรียมไว้ สลับแท็บแล้วขึ้นทันที
    setTimeout(() => { ensureHistory(); warmGuess(); }, 3000);   // หลัง animation ตอนเปิดแอพจบ (โหลดเสร็จแล้วหน้าแรกต้องวาดใหม่ 1 ครั้ง)
  })();
  return refreshP;
}

const listLoading = {};
function saveLists() {
  const out = {};
  for (const m of Object.keys(S.lists).sort().reverse()) {
    const L = S.lists[m];
    if (!L || !L.data || L.dirty) continue;
    out[m] = L.data;
    if (Object.keys(out).length >= MAX_CACHED_LISTS) break;
  }
  LS.set('ttm_lists', out);
}
function loadList(month, bg) {
  if (!S.cfg) return Promise.resolve();
  if (listLoading[month]) return listLoading[month];
  const ep = S.epoch;
  listLoading[month] = (async () => {
    let stale = false;
    try {
      const r = await api('listTransactions', { month, limit: 500 });
      stale = ep < S.epoch;
      const old = S.lists[month];
      if (old && old.epoch === ep && !old.dirty && !stale && JSON.stringify(old.data) === JSON.stringify(r)) { /* ไม่เปลี่ยน: ใช้ของเดิม */ }
      else S.lists[month] = { data: r, epoch: ep, dirty: stale };
      delete S.listErr[month];
      saveLists();
    } catch (e) {
      if (!S.lists[month]) S.listErr[month] = e.message;
      else if (!bg) toast(e.message);
    } finally {
      delete listLoading[month];
    }
    if (S.view === 'list' && S.month === month) render({ bg: true });
    else if (S.view === 'home' && month === curMonth()) render({ bg: true });   // งบวันนี้/คาดการณ์ใช้รายการเดือนนี้
    if (stale && S.sending === 0 && (month === S.month || month === curMonth())) loadList(month, true);
  })();
  return listLoading[month];
}

let flushing = false;
async function flushQueue() {
  if (flushing || !S.queue.length || !S.cfg) return true;
  flushing = true;
  updateSync();
  let aborted = false;
  try {
    while (S.queue.length) {
      const batch = S.queue[0];
      const op = S.ops.find((o) => o.key === batch.clientId);
      try {
        const r = await api('addTransactions', { clientId: batch.clientId, items: batch.items });
        if (op) {
          if (r && Array.isArray(r.added)) op.items.forEach((t, i) => { if (r.added[i]) t.id = r.added[i]; });
          confirmOp(op);
        }
      } catch (e) {
        if (e.offline || /Token ไม่ถูกต้อง|unauthorized/i.test(e.message)) { aborted = true; break; }
        toast('ส่งรายการที่ค้างไม่สำเร็จ: ' + e.message);
        if (op) dropOp(op);
      }
      S.queue.shift();
      LS.set('ttm_queue', S.queue);
    }
  } finally {
    flushing = false;
    updateSync();
    render({ bg: true });
  }
  return !aborted;
}
const syncNow = (silent) => flushQueue().then((ok) => (ok ? refresh(silent) : undefined));

// ------------------------------------------------------------ toast
let toastTimer = null, toastRaf = 0;
function toast(msg, action) {
  const t = $('#toast');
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
  cancelAnimationFrame(toastRaf);
  t.classList.remove('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, reduceMotion() ? 0 : 250);
}

// ------------------------------------------------------------ animation helpers (ล็อกตาม vsync ลื่นทุก 60/90/120Hz)
function springEl(el, frames, dur, easing) {
  if (!el || reduceMotion() || !el.animate) return;
  try { el.animate(frames, { duration: dur || 280, easing: easing || 'cubic-bezier(.22, 1, .36, 1)' }); } catch (e) { /* ignore */ }
}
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
// ตัวเลขที่เปลี่ยน: นับขึ้น/ลงให้เห็น, แถบกราฟ: ยืดด้วย GPU scaleX, รายการใหม่: เลื่อนเข้ามา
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
function skeleton(kind) {
  const rows = (n) => Array.from({ length: n }, () => h('div', { class: 'sk-row' }, h('span', { class: 'sk sk-a' }), h('span', { class: 'sk sk-b' })));
  if (kind === 'home') return [h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-hero' }), h('div', { class: 'sk sk-rail' }), h('div', { class: 'card' }, rows(4))];
  return [h('div', { class: 'card' }, rows(7))];
}

// ------------------------------------------------------------ navigation / render
// ทำงานหนัก (สร้างหน้าใหม่) หลังเบราว์เซอร์วาดเฟรมถัดไปแล้ว:
// animation ที่วิ่งบน GPU (แถบเมนู, แผ่นจดเลื่อนลง) จะเริ่มทันทีที่แตะ ไม่ต้องรอ CPU สร้างหน้าเสร็จ
function afterPaint(fn) {
  if (reduceMotion()) { fn(); return; }
  requestAnimationFrame(() => setTimeout(fn, 0));
}
function go(view) {
  $('.dock').classList.remove('mini');
  if (view === S.view && !$('#v-' + view).hidden) { window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }); return; }
  const a = VIEWS.indexOf(S.view), b = VIEWS.indexOf(view);
  S.navDir = a < 0 || b < 0 ? 'up' : (b > a ? 'r' : 'l');
  S.view = view;
  document.body.dataset.view = view;  // ของบนท้องฟ้าเปลี่ยนพร้อมแถบเมนู ไม่รอสร้างหน้า
  if (Math.random() < meteorChance(new Date())) setTimeout(meteor, 380);   // บางครั้งมีดาวตกตอนเปลี่ยนหน้า (คืนฝนดาวตกถี่ขึ้น)
  if (view === 'list' && !S.month) S.month = curMonth();
  document.querySelectorAll('.tab').forEach((t) => {
    if (t.dataset.view === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  moveTabInk();                       // แถบเมนูเลื่อนทันที
  const show = () => {
    if (S.view !== view) return;      // กดแท็บอื่นต่อเร็ว ๆ: ทำแค่อันล่าสุด
    window.scrollTo(0, 0);
    render();
    if (view === 'list') loadList(S.month, !!S.lists[S.month]);
  };
  // หน้าที่สร้างไว้แล้วและข้อมูลไม่เปลี่ยน: โชว์ทันที  ต้องสร้างใหม่: รอให้แถบเมนูเริ่มเลื่อนก่อน 1 เฟรม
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
    const next = shiftMonth(S.month, k);                       // ดึงเดือนถัดไปในทิศเดียวกันรอไว้
    if (!S.lists[next] && next <= curMonth()) loadList(next, true);
  });
}

function isEditingMain() {
  if ($('#main .tx-del.arm')) return true;   // กำลังจะกดยืนยันลบ: เลื่อนวาดหน้าเบื้องหลังไปก่อน ปุ่ม "ลบ?" จะได้ไม่หายกลางคัน
  const a = document.activeElement;
  return !!(a && a !== document.body && $('#main').contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName));
}
function moveTabInk() {
  const i = VIEWS.indexOf(S.view);
  const ink = $('.tab-ink');
  if (!ink) return;
  ink.style.transform = `translate3d(${Math.max(0, i) * 100}%, 0, 0)`;
  ink.style.opacity = i < 0 ? 0 : 1;
  if (S.tabPrev >= 0 && i >= 0 && S.tabPrev !== i && !reduceMotion()) {
    const dir = i > S.tabPrev ? 1 : -1;
    const dist = Math.abs(i - S.tabPrev);
    // 1) เม็ดเลือกแท็บยืดพุ่งตามทิศทาง (เหมือนหยดน้ำ/ปรอทไหลผ่านคลื่น)
    let blob = ink.querySelector('.tab-blob');
    if (!blob) { blob = h('span', { class: 'tab-blob' }); ink.append(blob); }
    springEl(blob, [
      { transform: 'scale3d(1, 1, 1) skewX(0deg)' },
      { transform: `scale3d(${(1.32 + (dist - 1) * 0.14).toFixed(2)}, .82, 1) skewX(${dir * -8}deg)`, offset: 0.34 },
      { transform: `scale3d(.94, 1.06, 1) skewX(${dir * 2.5}deg)`, offset: 0.74 },
      { transform: 'scale3d(1, 1, 1) skewX(0deg)' }
    ], 400);
    // 2) คลื่นน้ำทะเลในบาร์กระเพื่อมโยกตามทิศที่สลับแท็บ
    const tide = $('#tabs .dock-tide');
    if (tide && tide.animate) {
      tide.animate([
        { transform: 'translate3d(0, 0, 0) scaleY(1)' },
        { transform: `translate3d(${dir * (9 + dist * 3)}px, -2px, 0) scaleY(1.18)`, offset: 0.32 },
        { transform: `translate3d(${dir * -4}px, 1px, 0) scaleY(.94)`, offset: 0.72 },
        { transform: 'translate3d(0, 0, 0) scaleY(1)' }
      ], { duration: 480, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
    // 3) ไอคอนแท็บที่ถูกเลือกเด้งรับ + ดาวในไอคอนภาพรวมหมุนวิบวับ
    const actBtn = $(`#tabs .tab[data-view="${S.view}"]`);
    const actSvg = actBtn && actBtn.querySelector('svg');
    if (actSvg && actSvg.animate) {
      actSvg.animate([
        { transform: 'translate3d(0, 2px, 0) scale(.86)' },
        { transform: 'translate3d(0, -2.5px, 0) scale(1.14)', offset: 0.48 },
        { transform: 'translate3d(0, 0, 0) scale(1)' }
      ], { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      const star = actSvg.querySelector('.ic-star');
      if (star && star.animate) {
        star.animate([
          { transform: 'rotate(-45deg) scale(.75)' },
          { transform: 'rotate(12deg) scale(1.18)', offset: 0.55 },
          { transform: 'rotate(0deg) scale(1)' }
        ], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      }
    }
    // 4) หลุมดำส่งคลื่นเลนส์ความโน้มถ่วงอ่อน ๆ + แสงสะท้อนขอบบาร์เมนูวาบรับการสลับหน้า
    bhReflex('soft');
  }
  S.tabPrev = i;
}

// ป้ายรุ่นของข้อมูลที่ใช้วาดหน้า: เช็คจาก "ตัวตน" ของ object ข้อมูล + สถานะ op (เร็ว ไม่ต้องแปลงข้อมูลทั้งหมดเป็นข้อความ)
// ข้อมูลจาก server ถูกแทนที่ด้วย object ใหม่เฉพาะตอนเนื้อหาเปลี่ยนจริง (ดู refresh / loadList)
const OID = new WeakMap(); let oidN = 0;
const oid = (o) => (o && typeof o === 'object' ? (OID.get(o) || (OID.set(o, ++oidN), oidN)) : 0);
function dataSig() {
  const L = S.month && S.lists[S.month];
  const ops = S.ops.map((o) => oid(o) + ':' + o.kind + (o.confirmed || 0) + (o.items || [o.after || o.tx]).map((t) => (t && t.pending ? 'p' : '') + (t && t.queued ? 'q' : '')).join('')).join(',');
  return [oid(S.server), oid(S.presetsLocal), S.serverEpoch, S.month, L ? oid(L.data) + ':' + L.epoch : '-', S.listErr[S.month] || '', ops].join('|');
}
function viewSig(cur) {
  const now = new Date();   // คำทัก/วันที่/ระดับน้ำทะเล/แสงแดดเปลี่ยนตามเวลา แม้ข้อมูลไม่เปลี่ยน
  return [cur, dataSig(), S.queue.length, !!S.installEvt, greeting(now), now.toDateString(), cur === 'home' ? moonText(now) + ':' + now.getHours() + ':' + S.homeMonthMode + ':' + homeDataSig() : '', cur === 'list' ? S.typeFilter + ':' + S.walletFilter + ':' + S.catFilter + ':' + now.getHours() : '', cur === 'wallets' ? (S.bhWarp ? 'w1' : 'w0') : ''].join('|');
}
function render(opts) {
  opts = opts || {};
  // กำลังพิมพ์อยู่ในหน้า: เลื่อนการวาดใหม่ไปหลังพิมพ์เสร็จ จะได้ไม่หลุดโฟกัส
  if (opts.bg && isEditingMain()) { S.deferRender = true; return; }
  S.deferRender = false;
  const ds = dataSig();
  if (ds !== S.derivedSig || !S.boot) { derive(); S.derivedSig = ds; }
  const setup = !S.cfg || S.view === 'setup';
  const cur = setup ? 'setup' : S.view;
  const key = viewSig(cur);
  if (opts.bg && key === S.lastKey) return;          // ข้อมูลไม่เปลี่ยน ไม่ต้องวาดใหม่ (ไม่กระพริบ)
  S.lastKey = key;
  S.viewKey = S.viewKey || {};

  for (const v of ['setup', 'home', 'list', 'wallets']) $('#v-' + v).hidden = cur !== v;
  document.body.dataset.view = cur;   // ท้องฟ้าเลือกของประจำหน้าจากค่านี้
  updateSky(new Date(), cur);         // ดวงจันทร์/กลุ่มดาว/ดาวเคราะห์/แสงขอบฟ้าให้ตรงกับเวลาจริง (sky.js)
  $('#tabs').hidden = setup;
  $('#btn-add').hidden = setup || !S.boot;
  const eyeBtn = $('#btn-eye');
  if (eyeBtn) eyeBtn.hidden = setup || !S.boot;
  document.querySelectorAll('.tab').forEach((b) => {
    if (b.dataset.view === S.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  moveTabInk();
  $('.brand').textContent = { home: 'TT Money', list: 'รายการ', wallets: 'กระเป๋า', setup: 'ตั้งค่า' }[cur] || 'TT Money';

  const el = $('#v-' + cur);
  const sig = cur + '|' + (cur === 'list' ? S.month : '');
  const entering = S.rendered !== sig;
  el.classList.remove('enter', 'enter-l', 'enter-r', 'enter-up');

  let ready = true;
  const reuse = !setup && S.boot && !opts.force && S.viewKey[cur] === key && el.children.length;   // หน้านี้สร้างไว้แล้วและข้อมูลไม่เปลี่ยน: แค่โชว์
  if (reuse) { /* ใช้หน้าเดิม */ }
  else if (setup) renderSetup();
  else if (!S.boot) { el.replaceChildren(...skeleton(cur === 'home' ? 'home' : 'list')); ready = false; }
  else if (cur === 'home') renderHome();
  else if (cur === 'list') ready = renderList();
  else if (cur === 'wallets') renderWallets();
  S.viewKey[cur] = ready && !setup ? key : null;

  if (entering && !reduceMotion()) {
    if (reuse) {
      // หน้าเดิม: element เดิม CSS animation จะไม่เล่นซ้ำ ใช้ animation ตัวเดียวเลื่อนเข้าทั้งหน้าแทน (เบากว่าด้วย)
      const dx = S.navDir === 'r' ? 22 : S.navDir === 'l' ? -22 : 0;
      // เลื่อน #main (มีเลเยอร์ของตัวเองอยู่แล้ว) ไม่ใช่ตัวหน้า: ไม่ต้องสร้างเลเยอร์ใหม่ = การ์ดจอไม่ต้องวาดทั้งหน้าใหม่ก่อนเริ่ม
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

// ------------------------------------------------------------ setup
function renderSetup() {
  const url = h('input', { class: 'input', id: 'cfg-url', type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://script.google.com/macros/s/.../exec', value: S.cfg ? S.cfg.url : '' });
  const token = h('input', { class: 'input', id: 'cfg-token', type: 'password', autocomplete: 'off', value: S.cfg ? S.cfg.token : '' });
  const err = h('p', { class: 'err', hidden: true });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'เชื่อมต่อ');
  const form = h('form', { class: 'stack card', onsubmit: async (e) => {
    e.preventDefault();
    const u = url.value.trim(), t = token.value.trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(u)) { err.textContent = 'URL ต้องเป็นลิงก์ Web app ของ Apps Script ที่ลงท้ายด้วย /exec'; err.hidden = false; return; }
    if (t.length < 20) { err.textContent = 'Token สั้นเกินไป คัดลอกมาจาก Execution log ให้ครบ'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'กำลังเชื่อมต่อ…'; err.hidden = true;
    const prev = S.cfg;
    const nextCfg = { url: u, token: t };
    try {
      const boot = await api('bootstrap', {}, nextCfg);
      if (boot && typeof boot === 'object') delete boot.now;
      if (prev && prev.url !== u) {
        S.lists = {}; S.listErr = {}; S.hist = null; S.ops = []; S.queue = [];
        S.presetsLocal = null; S.notBill = []; S.viewKey = {}; S.lastKey = '';
        ['ttm_lists', 'ttm_hist', 'ttm_queue', 'ttm_notbill', 'ttm_catWallet'].forEach((k) => LS.del(k));
      }
      S.cfg = nextCfg;
      S.server = boot; S.serverEpoch = S.epoch; S.lastRefresh = S.lastTry = Date.now();
      LS.set('ttm_cfg', S.cfg); LS.set('ttm_boot', boot);
      S.view = 'home'; render(); updateSync(); toast('เชื่อมต่อแล้ว');
      if (S.queue.length) flushQueue().then((ok) => { if (ok) refresh(true); });
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
      btn.disabled = false; btn.textContent = 'เชื่อมต่อ';
    }
  } },
    h('div', { class: 'field' }, h('label', { for: 'cfg-url' }, 'Web app URL'), url),
    h('div', { class: 'field' }, h('label', { for: 'cfg-token' }, 'Token'), token,
      h('label', { class: 'toggle' }, h('input', { type: 'checkbox', onchange: (e) => { token.type = e.target.checked ? 'text' : 'password'; } }), 'แสดง token')),
    err, btn,
    S.cfg ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { S.view = 'wallets'; render(); } }, 'ยกเลิก') : null
  );
  $('#v-setup').replaceChildren(
    h('div', null,
      h('h2', { class: 'setup-title' }, 'เชื่อมแอพกับ Google Sheet'),
      h('p', { class: 'muted' }, 'ใส่ Web app URL และ Token จาก Apps Script ครั้งเดียว แอพจะจำไว้ในเครื่องนี้')),
    form);
}

// ------------------------------------------------------------ home
const tw = (key, value, cls, count) => h('span', { class: cls || null, 'data-tw': key, 'data-v': value, 'data-count': count ? '1' : null }, money(value));

function renderHome() {
  const b = S.boot;
  const ws = wallets();
  const total = round2(ws.reduce((s, w) => s + Number(w.balance || 0), 0));
  const savings = round2(ws.filter((w) => w.type === 'Savings').reduce((s, w) => s + Number(w.balance || 0), 0));
  const notStarted = ws.every((w) => !w.opening);
  const now = new Date();

  const moonBtn = h('button', {
    type: 'button', class: 'moon-chip', 'aria-label': 'ดูท้องฟ้าคืนนี้และปล่อยดาวตก',
    onclick: () => {
      buzz(6);
      meteor();
      const sc = $('.sky-card');
      if (sc) {
        sc.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
        springEl(sc, [{ transform: 'scale(.99)' }, { transform: 'scale(1)' }], 320);
      }
    }
  }, h('span', { class: 'm-star', 'aria-hidden': 'true' }, '✦'), `${greeting(now)} · ${moonText(now)}`);

  const onHeadClick = (e) => {
    if (e.target.closest('.moon-chip, .day-tag')) return;
    const moon = $('.o-home .moon');
    if (!moon) return;
    const r = moon.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    if (dx * dx + dy * dy <= 48 * 48) moonToSun();
  };
  const els = [
    h('header', { class: 'v-head', onclick: onHeadClick },
      moonBtn,
      h('h1', { class: 'v-title' }, `${TH_DAYS_FULL[now.getDay()]} ${now.getDate()} ${TH_MONTHS[now.getMonth()]}`),
      dayTag(now)),
  ];
  if (notStarted) els.push(h('div', { class: 'notice' },
    'ยังไม่ได้ใส่ยอดตั้งต้นของกระเป๋า ยอดคงเหลือจะยังไม่ตรงกับเงินจริง',
    h('div', null, h('button', { class: 'btn', type: 'button', onclick: () => go('wallets') }, 'ตั้งยอดตั้งต้น'))));
  if (S.queue.length) els.push(h('div', { class: 'notice' },
    `มี ${S.queue.length} รายการที่ยังไม่ได้ส่งขึ้น Google Sheet (บันทึกไว้ในเครื่องแล้ว)`,
    h('div', null, h('button', { class: 'btn', type: 'button', onclick: () => syncNow(false) }, 'ส่งตอนนี้'))));

  els.push(todayCard(ws, total, savings));
  els.push(quickRow());
  els.push(walletRail(ws));
  els.push(monthCard(b.summary));
  const fc = forecastCard(round2(total - savings));
  if (fc) els.push(fc);
  els.push(recentSection(b.recent));
  els.push(skyCard(now));
  $('#v-home').replaceChildren(...els);
}

// ป้าย "วันนี้วันอะไร" (ข้อมูลใน days.js): แตะแล้วตัวประจำวันบินผ่านอีกรอบ + บอกเกร็ดของวันนี้
function dayTag(now) {
  const d = todayDay(now);
  return h('button', {
    type: 'button', class: 'day-tag' + (d.special ? ' special' : ''), 'aria-label': `วันนี้: ${d.name} แตะเพื่อดูเกร็ดของวันนี้`,
    onclick: () => { buzz(6); dayFly(new Date()); toast(d.note); }
  }, h('span', { class: 'dt-emo', 'aria-hidden': 'true' }, d.emoji), d.name);
}

// ---------- การ์ด "ท้องฟ้าคืนนี้" (ข้อมูลจาก sky.js คำนวณในเครื่อง) ----------
const PLANET_COLOR = { mercury: '#B9B4AE', venus: '#F1D79C', earth: '#5B9BEA', mars: '#E7836B', jupiter: '#D9AE80', saturn: '#E3C98F' };
// เวลาไทยเสมอ (คำนวณจากกรุงเทพฯ) แม้เครื่องตั้งโซนเวลาอื่น
const bkkTime = (d) => { try { return d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) { return hhmm(d); } };
const thDate = (d) => `${d.getDate()} ${TH_MONTHS[d.getMonth()]}`;
const daysFrom = (now, d) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
// แผนภาพระบบสุริยะมองจากด้านบน (ทิศ 0° ของสุริยวิถีอยู่ขวา ดาวโคจรทวนเข็ม) ระยะวงโคจรไม่ได้ตามสัดส่วนจริง
function orrerySvg(hel) {
  const R = { mercury: 13, venus: 21, earth: 30, mars: 40, jupiter: 53, saturn: 66 }, SZ = { mercury: 2.2, venus: 3.2, earth: 3.4, mars: 2.8, jupiter: 5, saturn: 4.4 };
  let orbits = '', dots = '';
  for (const k of Object.keys(R)) {
    const th = -hel[k].lon * Math.PI / 180, x = (75 + R[k] * Math.cos(th)).toFixed(1), y = (75 + R[k] * Math.sin(th)).toFixed(1);
    orbits += `<circle cx="75" cy="75" r="${R[k]}"/>`;
    dots += (k === 'saturn' ? `<ellipse cx="${x}" cy="${y}" rx="8" ry="2.2" fill="none" stroke="${PLANET_COLOR.saturn}" stroke-width="1.1" transform="rotate(-18 ${x} ${y})"/>` : '')
      + `<circle cx="${x}" cy="${y}" r="${SZ[k]}" fill="${PLANET_COLOR[k]}"/>`;
  }
  const el = document.createElement('div');
  el.className = 'orrery';
  el.innerHTML = `<svg viewBox="0 0 150 150" width="136" height="136" aria-hidden="true"><circle cx="75" cy="75" r="7" fill="#FFB347"/><circle cx="75" cy="75" r="11" fill="#FFB347" opacity=".25"/><g fill="none" class="orb">${orbits}</g>${dots}</svg>`;
  return el;
}
function skyCard(now) {
  const t = skyTonight(now);
  const row = (label, ...body) => h('div', { class: 'sky-row' }, h('div', { class: 'sky-k' }, label), h('div', { class: 'sky-v' }, ...body));
  const sub = (txt) => h('div', { class: 'sky-sub' }, txt);

  const mc = t.moonCount;
  const moonLines = [h('div', null, moonText(now)),
    sub(mc.days <= 0 ? '' : mc.full ? `อีก ${mc.days} วันเต็มดวง` : `อีก ${mc.days} วันเดือนมืด`)];
  if (t.superTonight) moonLines.push(sub(`ซูเปอร์มูน: ดวงจันทร์อยู่ใกล้โลก ดูใหญ่กว่าปกติ ~${t.bigger}% และสว่างกว่าปกติ`));
  else if (t.nextSuper) moonLines.push(sub(`ซูเปอร์มูนครั้งถัดไป ${thDate(t.nextSuper.date)} (อีก ${daysFrom(now, t.nextSuper.date)} วัน)`));

  const seen = t.planets.filter((p) => p.when);
  const planetLines = seen.length
    ? seen.map((p) => h('div', { class: 'sky-pl' }, h('i', { style: `background:${PLANET_COLOR[p.key]}` }), h('div', null, h('b', null, p.th), ' ' + p.when, sub(p.note))))
    : [h('div', null, 'คืนนี้ดาวเคราะห์อยู่ใกล้ดวงอาทิตย์ทั้งหมด มองไม่เห็น')];
  const hidden = t.planets.filter((p) => !p.when);
  if (seen.length && hidden.length) planetLines.push(sub(`มองไม่เห็นคืนนี้: ${hidden.map((p) => p.th).join(', ')} (อยู่ทิศเดียวกับดวงอาทิตย์ แสงแดดกลบ)`));

  const c = t.constellation;
  const constBox = h('div', { class: 'sky-const-box', 'aria-hidden': 'true' });
  constBox.innerHTML = constSvg(c);
  const sh = t.showers, moonNote = (lit) => (lit < 0.35 ? 'แสงจันทร์น้อย ดูได้ดี' : lit > 0.65 ? 'แสงจันทร์ค่อนข้างแรง จะเห็นดวงที่สว่าง ๆ เท่านั้น' : 'มีแสงจันทร์บ้าง');
  const showerLines = sh.tonight
    ? [h('div', null, h('b', null, `คืนนี้ฝนดาวตก${sh.tonight.th}`), ` (${sh.tonight.en})`),
      sub(`${sh.tonight.best} · ที่มืดสนิทเห็นได้ถึง ~${sh.tonight.zhr} ดวง/ชม. ในเมืองจะน้อยกว่านี้มาก · ${moonNote(sh.tonight.moon)}`)]
    : sh.next ? [h('div', null, `ครั้งถัดไป: ${sh.next.th} (${sh.next.en})`),
      sub(`คืน ${thDate(sh.next.peak)} (อีก ${sh.next.days} วัน) · ${sh.next.best} · ${moonNote(sh.next.moon)}`)] : [];

  const wishBtn = h('button', {
    type: 'button', class: 'sky-wish', 'aria-label': 'ปล่อยดาวตกบนท้องฟ้า',
    onclick: (e) => {
      buzz(6);
      meteor();
      springEl(e.currentTarget, [{ transform: 'scale(.9)' }, { transform: 'scale(1.06)', offset: 0.5 }, { transform: 'scale(1)' }], 260);
    }
  }, h('span', { class: 'w-star', 'aria-hidden': 'true' }, '✦'), 'ดาวตก');

  // น้ำขึ้น–น้ำลงตามแรงดวงจันทร์ (คำนวณสดตามชั่วโมง + กราฟคลื่น SVG จิ๋ว + เกร็ดทะเล)
  const tide = tideInfo(now);
  const tideGraph = h('div', { class: 'tide-graph' });
  tideGraph.innerHTML = tideSvg(tide);
  const tideAxis = h('div', { class: 'tide-axis num', 'aria-hidden': 'true' },
    h('span', null, '00:00'), h('span', null, '12:00'), h('span', null, '24:00'));

  // สีธรรมชาติประจำวัน (Pigment of the Day)
  const pig = t.pigment;
  const pigHead = h('div', { class: 'pig-head' },
    h('i', { class: 'pig-swatch', 'aria-hidden': 'true' }),
    h('div', null,
      h('div', null, h('b', null, pig.th), h('span', { class: 'pig-en' }, ' · ' + pig.en)),
      sub(pig.origin)));

  return h('section', { class: 'card sky-card' },
    h('div', { class: 'sec-head' },
      h('h2', null, 'ท้องฟ้าและโลกวันนี้'),
      h('div', { class: 'sky-head-r' }, h('span', { class: 'sky-loc' }, 'กรุงเทพฯ'), wishBtn)),
    h('div', { class: 'sky-solar' }, orrerySvg(t.helio),
      h('div', null,
        h('ul', { class: 'sky-legend' }, ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn'].map((k) =>
          h('li', null, h('i', { style: `background:${PLANET_COLOR[k]}` }), k === 'earth' ? 'โลก' : ((t.planets.find((p) => p.key === k) || {}).th || k)))),
        sub('ตำแหน่งดาวเคราะห์วันนี้ มองลงมาจากด้านบน (ระยะไม่ได้ตามจริง)'))),
    row('ดวงจันทร์', ...moonLines),
    row('ดวงอาทิตย์', h('div', null, `ขึ้น ${bkkTime(t.sun.rise)} · ตก ${bkkTime(t.sun.set)}`), sub(`กลางวันยาว ${t.solarTerm.dlText}`)),
    row('ดาวเคราะห์', ...planetLines),
    row('กลุ่มดาว', h('div', { class: 'sky-const-wrap' }, constBox, h('div', null, h('div', null, h('b', null, c.th)), sub(`${c.where} · ${c.tip}`)))),
    row('ฝนดาวตก', ...showerLines),
    row('น้ำทะเล',
      h('div', { class: 'tide-head' }, h('b', null, tide.state), h('span', { class: 'tide-pill' }, tide.kind)),
      tideGraph, tideAxis, sub(tide.fact)),
    row('สีวันนี้', pigHead, sub(pig.fact)));
}

const TH_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
// คำทักตามช่วงเวลา (ราตรีสวัสดิ์ = ฝันดีก่อนนอน ใช้ตอนดึกเท่านั้น)
function greeting(d) {
  const hr = d.getHours();
  if (hr < 5) return 'ดึกแล้วนะ พักผ่อนบ้าง';
  if (hr < 11) return 'อรุณสวัสดิ์';
  if (hr < 13) return 'สวัสดีตอนเที่ยง';
  if (hr < 16) return 'สวัสดีตอนบ่าย';
  if (hr < 19) return 'สวัสดีตอนเย็น';
  if (hr < 22) return 'สวัสดีตอนค่ำ';
  return 'ราตรีสวัสดิ์';
}

// งบวันนี้ = (เงินที่ใช้ได้ − บิลประจำที่ยังไม่จ่าย + ที่จ่ายไปแล้ววันนี้) ÷ จำนวนวันที่เหลือในเดือน (นับวันนี้ด้วย)
// บวกที่จ่ายวันนี้กลับเข้าไป จะได้ไม่ใช่ว่ายิ่งจ่าย งบวันนี้ยิ่งหด
// บิลประจำ (insight.js) กันไว้ก่อน: จ่ายบิลวันไหน งบวันนั้นไม่ตก เพราะกันเงินไว้แล้ว (ที่จ่ายวันนี้จึงไม่นับบิล)
function dailyBudget(ws, avail) {
  const now = new Date();
  const today = ymdOf(now);
  const saving = new Set(ws.filter((w) => w.type === 'Savings').map((w) => w.name));
  const cm = deriveListFor(curMonth());
  const src = cm ? cm.items : (S.boot.recent || []);
  const ins = insightData(avail);
  const reserve = ins ? ins.billsSum : 0;
  const spentAll = src.filter((t) => t.type === 'Expense' && normDT(t.dateTime).slice(0, 10) === today && !saving.has(t.wallet))
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const spent = round2(Math.max(0, spentAll - (ins ? ins.billPaidToday : 0)));
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = dim - now.getDate() + 1;
  if (avail - reserve + spent <= 0) return { empty: true, spent, daysLeft, reserve, billsOnly: avail + spent > 0 };
  const perDay = Math.floor((avail - reserve + spent) / daysLeft);
  const left = round2(perDay - spent);
  return { perDay, left, spent, daysLeft, reserve, nBills: ins ? ins.bills.length : 0, frac: perDay > 0 ? Math.max(0, Math.min(1, left / perDay)) : 0 };
}

// การ์ดหลัก: โฟกัสตัวเลขงบวันนี้ + แถบวัดแสงสุริยะแบบเรียบโปร่ง + ดวงอาทิตย์มีชีวิต + ยอดรวมด้านล่าง
function todayCard(ws, total, savings) {
  const avail = round2(total - savings);
  const d = dailyBudget(ws, avail);
  const state = d.empty || d.left < 0 ? 'over' : d.frac <= 0.2 ? 'near' : 'ok';
  const pct = d.empty ? 0 : Math.round(d.frac * 100);
  let main;
  if (d.empty) {
    main = [
      h('div', { class: 't-head' }, h('span', { class: 't-lbl' }, d.billsOnly ? 'เงินที่เหลือพอแค่จ่ายบิล' : 'เงินที่ใช้ได้หมดแล้ว'), h('span', { class: 't-days' }, `อีก ${d.daysLeft} วัน`)),
      h('div', { class: 't-sub' }, d.billsOnly ? `ต้องกันไว้จ่ายบิลประจำ ${money(d.reserve)} บาท` : 'ลองโอนจากเงินเก็บ หรือรอรายรับเข้า')
    ];
  } else {
    main = [
      h('div', { class: 't-head' },
        h('span', { class: 't-lbl' }, d.left >= 0 ? 'วันนี้ใช้ได้อีก' : 'วันนี้ใช้เกินงบ'),
        h('span', { class: 't-days' }, `อีก ${d.daysLeft} วันจะสิ้นเดือน`)),
      h('div', { class: 't-amt num bal' }, h('small', null, '฿'), d.left >= 0 ? tw('dleft', d.left, null, true) : tw('dover', Math.abs(d.left))),
      h('div', { class: 'h-gauge', 'aria-hidden': 'true' },
        h('span', { class: 'h-bar' },
          h('i', { class: 'h-bar-fill', 'data-bar': 'today', 'data-w': String(pct) }))),
      h('div', { class: 'h-meta num' },
        h('span', { class: 'h-pct' }, `เหลือ ${pct}%`),
        h('span', { class: 'h-spent' }, 'จ่ายแล้ว ', h('span', { class: 'bal' }, money(d.spent)), ' / ', h('span', { class: 'bal' }, money(d.perDay)))),
      d.reserve > 0 ? h('button', { type: 'button', class: 'h-res', onclick: (e) => { e.stopPropagation(); const c = $('.fc'); if (c) c.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); } },
        `กันไว้จ่ายบิลประจำ ${d.nBills} รายการ `, h('span', { class: 'bal num' }, money(d.reserve)), uiIcon('chevR', 13)) : null
    ];
  }
  const onHeroClick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.right - 36), dy = e.clientY - (r.top + 36);
    if (dx * dx + dy * dy <= 54 * 54) solarFlare(e.currentTarget);
  };
  const o4 = h('i', { class: 'orb o4' }), o3 = h('i', { class: 'orb o3' });
  const o2 = h('i', { class: 'orb o2' }), o1 = h('i', { class: 'orb o1' });
  const rays = h('i', { class: 'sun-rays' }), plasma = h('i', { class: 'sun-plasma' }), gran = h('i', { class: 'sun-gran' });
  orbitRefs = { o1, o2, o3, o4, rays, plasma, gran };
  applyOrbitAngles();
  return h('section', { class: 'hero ' + state, 'data-flash': '', onclick: onHeroClick },
    h('div', { class: 'hero-orbits', 'aria-hidden': 'true' },
      o4, o3, o2, o1,
      h('span', { class: 'hero-sun' },
        h('i', { class: 'sun-aura' }),
        rays, plasma,
        h('span', { class: 'sun-core' }, gran))),
    h('div', { class: 'hero-top' }, main),
    h('div', { class: 'perf', 'aria-hidden': 'true' }),
    h('div', { class: 'hero-foot' },
      h('div', null, h('span', null, 'ยอดรวม'), h('b', { class: 'num bal' }, tw('total', total))),
      h('div', null, h('span', null, 'ใช้ได้'), h('b', { class: 'num bal' }, tw('avail', avail))),
      h('div', null, h('span', null, 'เงินเก็บ'), h('b', { class: 'num bal' }, tw('sav', savings)))));
}
// ดาว 4 วงโคจร + ดวงอาทิตย์ 3 ชั้น หมุนไปข้างหน้าทิศทางเดียวตลอดทั้งตอนเลื่อนลงและเลื่อนขึ้น (สะสม |ΔscrollY|, นิ่ง = 0 แบต)
// พร้อมให้รัศมีแสงอาทิตย์บนดวงจันทร์ (.moon-reflex) หายใจสะท้อนรับจังหวะการหมุนของดวงอาทิตย์
let orbitDist = 0, orbitRefs = null, moonDom = null, skyFxUntil = 0;
function getMoonDom() {
  if (moonDom && moonDom.mr && moonDom.mr.isConnected) return moonDom;
  moonDom = { mr: $('.o-home .moon-reflex'), ring: $('#moon-halo-ring'), tide: $('#moon-tide-arcs') };
  return moonDom;
}
const moonReflexEl = () => getMoonDom().mr;
function applyOrbitAngles() {
  if (!orbitRefs || reduceMotion() || HAS_SCROLL_TL) return;
  const d = orbitDist;
  orbitRefs.o1.style.rotate = (d * 0.34).toFixed(2) + 'deg';
  orbitRefs.o2.style.rotate = (d * 0.22).toFixed(2) + 'deg';
  orbitRefs.o3.style.rotate = (d * 0.14).toFixed(2) + 'deg';
  orbitRefs.o4.style.rotate = (d * 0.08).toFixed(2) + 'deg';
  orbitRefs.rays.style.rotate = (d * 0.17).toFixed(2) + 'deg';
  orbitRefs.plasma.style.rotate = (-d * 0.26).toFixed(2) + 'deg';
  orbitRefs.gran.style.rotate = (d * 0.21).toFixed(2) + 'deg';
  const md = getMoonDom();
  if (md.mr) {
    const w = 0.5 - 0.5 * Math.cos(d * 0.022);
    md.mr.style.opacity = (0.28 + 0.54 * w).toFixed(2);
    md.mr.style.scale = (0.94 + 0.18 * w).toFixed(3);
  }
  if (md.ring) md.ring.style.rotate = (d * 0.14).toFixed(2) + 'deg';
  if (md.tide) md.tide.style.rotate = (-d * 0.22).toFixed(2) + 'deg';
}
// ปลุกพลังดวงจันทร์แบบ Tidal Gravity Implosion (3 องก์: ดูดแรงโน้มถ่วง → ซัดคลื่นกระแสน้ำ 3 ระลอก → คลื่นน้ำลงไหลคืน)
function moonReflex() {
  if (reduceMotion() || S.view !== 'home' || sheetOpen()) return;
  const wrap = $('.o-home .moon-wrap'), moon = $('.o-home .moon'), md = getMoonDom();
  const mr = md.mr, aura = $('#moon-aura'), ring = md.ring, tide = md.tide;
  const ease = 'cubic-bezier(.22, 1, .36, 1)', easeOut = 'cubic-bezier(.16, 1, .3, 1)';
  const addFx = (cls) => { const el = h('i', { class: cls }); wrap.append(el); return el; };

  // Act I: Gravitational Pull (0–220ms) — วงคลื่นดูดเข้า + เส้นแสงดาว 6 สายพุ่งบีบอัดเข้าแกน
  if (wrap && wrap.animate) {
    const inw = addFx('ma-inward');
    const ia = inw.animate([
      { transform: 'scale(1.62)', opacity: 0 },
      { transform: 'scale(1.10)', opacity: .85, offset: 0.45 },
      { transform: 'scale(.46)', opacity: 0 }
    ], { duration: 220, easing: 'cubic-bezier(.55, 0, .8, .25)' });
    ia.onfinish = ia.oncancel = () => inw.remove();

    for (let k = 0; k < 6; k++) {
      const deg = ((k / 6) * 360 + 18 + 180).toFixed(1);
      const p = addFx('ma-pull');
      const pa = p.animate([
        { transform: `rotate(${deg}deg) translateX(-72px) scaleX(1.7)`, opacity: 0 },
        { transform: `rotate(${deg}deg) translateX(-38px) scaleX(1.2)`, opacity: .95, offset: 0.5 },
        { transform: `rotate(${deg}deg) translateX(-14px) scaleX(.4)`, opacity: 0 }
      ], { duration: 210, easing: 'cubic-bezier(.55, 0, .85, .3)' });
      pa.onfinish = pa.oncancel = () => p.remove();
    }
  }

  // ทุกชั้นใช้ไทม์ไลน์ 1,000ms ร่วมกัน (หดดึงเข้าพร้อมกันที่ 220ms → ปะทุพร้อมกันที่ ~440ms → จบที่มุมสมมาตร 90°/-180° ไม่มีจังหวะดีดกลับ)
  if (moon && moon.animate) moon.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.89)', offset: 0.22 },
    { transform: 'scale(1.16)', offset: 0.42 },
    { transform: 'scale(.98)', offset: 0.72 },
    { transform: 'scale(1)' }
  ], { duration: 1000, easing: ease });
  if (aura && aura.animate) aura.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.80)', offset: 0.22 },
    { transform: 'scale(1.46)', offset: 0.44 },
    { transform: 'scale(1)' }
  ], { duration: 1000, easing: ease });
  if (ring && ring.animate) ring.animate([
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(.88) rotate(-8deg)', offset: 0.22 },
    { transform: 'scale(1.18) rotate(78deg)', offset: 0.46 },
    { transform: 'scale(1) rotate(90deg)' }
  ], { duration: 1000, easing: ease });
  if (tide && tide.animate) tide.animate([
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(.85) rotate(-14deg)', offset: 0.22 },
    { transform: 'scale(1.16) rotate(-162deg)', offset: 0.48 },
    { transform: 'scale(1) rotate(-180deg)' }
  ], { duration: 1000, easing: ease });
  if (mr && mr.animate) {
    const baseOp = parseFloat(mr.style.opacity) || 0.34;
    mr.animate([
      { transform: 'scale(1)', opacity: baseOp },
      { transform: 'scale(.84)', opacity: Math.max(.2, baseOp * 0.7), offset: 0.22 },
      { transform: 'scale(1.52)', opacity: 1, offset: 0.44 },
      { transform: 'scale(1)', opacity: baseOp }
    ], { duration: 1000, easing: ease });
  }

  // Act II: Spring Tide Surge (220–700ms) — คลื่นกระแสน้ำทรงรี 3 ระลอกซ้อน
  if (wrap && wrap.animate) {
    setTimeout(() => {
      if (S.view !== 'home' || sheetOpen() || !wrap.isConnected) return;
      ['ma-ripple', 'ma-ripple r2', 'ma-ripple r3'].forEach((cls, idx) => {
        setTimeout(() => {
          if (S.view !== 'home' || sheetOpen() || !wrap.isConnected) return;
          const rp = addFx(cls);
          const ra = rp.animate([
            { transform: 'rotate(-18deg) scale(.45, .36)', opacity: .92 },
            { transform: 'rotate(-18deg) scale(1.85, 1.46)', opacity: 0 }
          ], { duration: 740, easing: easeOut });
          ra.onfinish = ra.oncancel = () => rp.remove();
        }, idx * 110);
      });
    }, 220);

    // Act III: Ebb & Settle (700–1,450ms) — คลื่นสะท้อนบางๆ ไหลย้อนคืน
    setTimeout(() => {
      if (S.view !== 'home' || sheetOpen() || !wrap.isConnected) return;
      const ec = addFx('ma-echo');
      const ea = ec.animate([
        { transform: 'scale(1.36) rotate(0deg)', opacity: 0 },
        { transform: 'scale(1.16) rotate(-14deg)', opacity: .48, offset: 0.38 },
        { transform: 'scale(.98) rotate(-28deg)', opacity: 0 }
      ], { duration: 720, easing: ease });
      ea.onfinish = ea.oncancel = () => ec.remove();
    }, 700);
  }
}
// ลำแสงสะท้อนเชื่อมระหว่างดวงอาทิตย์ในการ์ด ↔ ดวงจันทร์บนท้องฟ้า (GPU transform/opacity ล้วน ลบเองหลังจบ)
function sunMoonLink(dir) {
  if (reduceMotion() || !document.body.animate || S.view !== 'home' || sheetOpen()) return;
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
  // ละอองแสง 3 จุดวิ่งส่งสัญญาณจากต้นทางไปปลายทาง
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
    if (S.view !== 'home' || sheetOpen()) return;
    const ring = h('i', { class: 'sm-ring', 'aria-hidden': 'true', style: `left:${x2.toFixed(1)}px;top:${y2.toFixed(1)}px` });
    document.body.append(ring);
    const ra = ring.animate([
      { transform: 'scale(.38)', opacity: 0 },
      { transform: 'scale(.88)', opacity: .95, offset: 0.28 },
      { transform: 'scale(1.48)', opacity: 0 }
    ], { duration: 600, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    ra.onfinish = ra.oncancel = () => ring.remove();
    if (up) moonReflex();
    else { const hero = $('#v-home .hero'); if (hero) solarFlare(hero, true); }
  }, 160);
}
function moonToSun() {
  if (reduceMotion() || S.view !== 'home' || sheetOpen()) return;
  const now = performance.now();
  if (now < skyFxUntil) return;
  skyFxUntil = now + 1100;
  buzz(6);
  moonReflex();
  setTimeout(() => { if (S.view === 'home' && !sheetOpen()) sunMoonLink('down'); }, 220);
}
// แตะดวงอาทิตย์ในการ์ดหลัก: พายุสุริยะปะทุแบบ Overcharged CME (บีบอัดสนามแม่เหล็ก → กำแพงพลาสมา + Parker Spiral + สะเทือนวงโคจร → ไอร้อนคืนแกน)
function solarFlare(hero, fromMoon) {
  if (reduceMotion() || !hero || !hero.isConnected || S.view !== 'home' || sheetOpen()) return;
  if (!fromMoon) {
    const now = performance.now();
    if (now < skyFxUntil) return;
    skyFxUntil = now + 1100;
  }
  const sun = hero.querySelector('.hero-sun');
  if (!sun || !sun.animate) return;
  if (!fromMoon) buzz(6);
  const aura = sun.querySelector('.sun-aura'), rays = sun.querySelector('.sun-rays');
  const plasma = sun.querySelector('.sun-plasma'), core = sun.querySelector('.sun-core');
  const o1 = hero.querySelector('.o1'), o2 = hero.querySelector('.o2');
  const ease = 'cubic-bezier(.22, 1, .36, 1)', easeOut = 'cubic-bezier(.16, 1, .3, 1)';
  const addFx = (cls) => { const el = h('i', { class: cls, 'aria-hidden': 'true' }); sun.append(el); return el; };

  // Act I: Heavy Magnetic Compression (0–220ms) — วงแม่เหล็กหดบีบอัด + เส้นพลาสมา 6 สายพุ่งดูดเข้าแกน
  const inw = addFx('sf-inward');
  const ia = inw.animate([
    { transform: 'scale(1.75)', opacity: 0 },
    { transform: 'scale(1.12)', opacity: .95, offset: 0.45 },
    { transform: 'scale(.36)', opacity: 0 }
  ], { duration: 220, easing: 'cubic-bezier(.55, 0, .8, .25)' });
  ia.onfinish = ia.oncancel = () => inw.remove();

  for (let k = 0; k < 6; k++) {
    const deg = ((k / 6) * 360 + 22 + 180).toFixed(1);
    const p = addFx('sf-pull');
    const pa = p.animate([
      { transform: `rotate(${deg}deg) translateX(-86px) scaleX(1.9)`, opacity: 0 },
      { transform: `rotate(${deg}deg) translateX(-42px) scaleX(1.3)`, opacity: 1, offset: 0.48 },
      { transform: `rotate(${deg}deg) translateX(-14px) scaleX(.35)`, opacity: 0 }
    ], { duration: 215, easing: 'cubic-bezier(.55, 0, .85, .3)' });
    pa.onfinish = pa.oncancel = () => p.remove();
  }

  // ทุกชั้นใช้ไทม์ไลน์ 1,080ms ร่วมกันและจบที่มุมสมมาตร (rays 90° / plasma 0°) ไม่มีจังหวะดีดกลับ
  if (core && core.animate) core.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(.78)', offset: 0.20 },
    { transform: 'scale(1.34)', offset: 0.40 },
    { transform: 'scale(.95)', offset: 0.72 },
    { transform: 'scale(1)' }
  ], { duration: 1080, easing: ease });
  if (aura && aura.animate) aura.animate([
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(.70)', opacity: .55, offset: 0.20 },
    { transform: 'scale(1.76)', opacity: 1, offset: 0.42 },
    { transform: 'scale(1)', opacity: 1 }
  ], { duration: 1080, easing: ease });
  if (rays && rays.animate) rays.animate([
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(.84) rotate(-18deg)', offset: 0.20 },
    { transform: 'scale(1.32) rotate(78deg)', offset: 0.46 },
    { transform: 'scale(1) rotate(90deg)' }
  ], { duration: 1080, easing: ease });
  if (plasma && plasma.animate) plasma.animate([
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(.80) rotate(28deg)', offset: 0.20 },
    { transform: 'scale(1.38) rotate(-52deg)', offset: 0.44 },
    { transform: 'scale(1.04) rotate(10deg)', offset: 0.76 },
    { transform: 'scale(1) rotate(0deg)' }
  ], { duration: 1080, easing: ease });

  // Act II: Overcharged CME Eruption (220–920ms)
  setTimeout(() => {
    if (S.view !== 'home' || sheetOpen() || !hero.isConnected || !sun.isConnected) return;
    const wash = h('i', { class: 'sf-wash', 'aria-hidden': 'true' });
    hero.append(wash);
    const wa = wash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], { duration: 760, easing: easeOut });
    wa.onfinish = wa.oncancel = () => wash.remove();

    const fl = addFx('sf-flash');
    const fa = fl.animate([
      { transform: 'scale(.48)', opacity: 0 },
      { transform: 'scale(1.26)', opacity: 1, offset: 0.24 },
      { transform: 'scale(1.72)', opacity: 0 }
    ], { duration: 420, easing: ease });
    fa.onfinish = fa.oncancel = () => fl.remove();

    [32, 122].forEach((deg) => {
      const bar = addFx('sf-flare-bar');
      const ba = bar.animate([
        { transform: `rotate(${deg}deg) scaleX(.06)`, opacity: 0 },
        { transform: `rotate(${deg + 3}deg) scaleX(1.16)`, opacity: .95, offset: 0.24 },
        { transform: `rotate(${deg + 6}deg) scaleX(.76)`, opacity: 0 }
      ], { duration: 460, easing: easeOut });
      ba.onfinish = ba.oncancel = () => bar.remove();
    });

    [['sf-wall', 2.20, 820, 1], ['sf-wall w2', 1.85, 880, .86]].forEach(([cls, sc, dur, op], i) => {
      setTimeout(() => {
        if (S.view !== 'home' || sheetOpen() || !sun.isConnected) return;
        const w = addFx(cls);
        const wAnim = w.animate([
          { transform: 'scale(.26)', opacity: op },
          { transform: `scale(${sc})`, opacity: 0 }
        ], { duration: dur, easing: easeOut });
        wAnim.onfinish = wAnim.oncancel = () => w.remove();
      }, i * 110);
    });

    // Double-Layer Parker Spiral SVG
    const sp = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sp.setAttribute('class', 'sf-spiral');
    sp.setAttribute('viewBox', '0 0 184 184');
    sp.setAttribute('fill', 'none');
    sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML =
      '<path d="M92 58 Q126 54 152 84" stroke="#FF8A2B" stroke-width="3.2" stroke-opacity=".75" stroke-linecap="round"/>' +
      '<path d="M92 58 Q126 54 152 84" stroke="#FFF6D4" stroke-width="1.3" stroke-opacity=".95" stroke-linecap="round"/>' +
      '<path d="M126 92 Q130 126 100 152" stroke="#FF9E38" stroke-width="3.2" stroke-opacity=".72" stroke-linecap="round"/>' +
      '<path d="M126 92 Q130 126 100 152" stroke="#FFF6D4" stroke-width="1.3" stroke-opacity=".95" stroke-linecap="round"/>' +
      '<path d="M92 126 Q58 130 32 100" stroke="#FF8A2B" stroke-width="3.2" stroke-opacity=".75" stroke-linecap="round"/>' +
      '<path d="M92 126 Q58 130 32 100" stroke="#FFF6D4" stroke-width="1.3" stroke-opacity=".95" stroke-linecap="round"/>' +
      '<path d="M58 92 Q54 58 84 32" stroke="#FF7424" stroke-width="3.0" stroke-opacity=".70" stroke-linecap="round"/>' +
      '<path d="M58 92 Q54 58 84 32" stroke="#FFF6D4" stroke-width="1.3" stroke-opacity=".92" stroke-linecap="round"/>';
    sun.append(sp);
    const sa = sp.animate([
      { transform: 'scale(.38) rotate(-32deg)', opacity: 0 },
      { transform: 'scale(1.06) rotate(14deg)', opacity: .96, offset: 0.30 },
      { transform: 'scale(1.56) rotate(56deg)', opacity: 0 }
    ], { duration: 880, easing: easeOut });
    sa.onfinish = sa.oncancel = () => sp.remove();

    // วงโคจร .o1–.o2 สะเทือนไล่เป็นระลอกรับคลื่นพายุสุริยะ
    if (o1 && o1.animate) setTimeout(() => { if (o1.isConnected && S.view === 'home') o1.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.32 }, { transform: 'scale(1)' }], { duration: 640, easing: ease }); }, 60);
    if (o2 && o2.animate) setTimeout(() => { if (o2.isConnected && S.view === 'home') o2.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.32 }, { transform: 'scale(1)' }], { duration: 700, easing: ease }); }, 125);
    if (!fromMoon) sunMoonLink('up');
  }, 220);

  // Act III: Thermal Afterglow (760–1,480ms)
  setTimeout(() => {
    if (S.view !== 'home' || sheetOpen() || !sun.isConnected) return;
    const ag = addFx('sf-afterglow');
    const aa = ag.animate([
      { transform: 'scale(1.42) rotate(0deg)', opacity: 0 },
      { transform: 'scale(1.18) rotate(14deg)', opacity: .54, offset: 0.36 },
      { transform: 'scale(.94) rotate(28deg)', opacity: 0 }
    ], { duration: 720, easing: ease });
    aa.onfinish = aa.oncancel = () => ag.remove();
  }, 760);
}

// กระเป๋าเป็นบัตรเลื่อนแนวนอน สีตามประเภท
const WALLET_LOOK = {
  Cash: { h: 152, ico: 'salary', lbl: 'เงินสด' }, Bank: { h: 218, ico: 'bank', lbl: 'ธนาคาร' },
  'E-wallet': { h: 188, ico: 'phone', lbl: 'e-wallet' }, Savings: { h: 40, ico: 'saving', lbl: 'เงินเก็บ' },
  Other: { h: 255, ico: 'more', lbl: 'อื่น ๆ' }
};
const walletLook = (w) => WALLET_LOOK[w.type] || WALLET_LOOK.Other;
function walletRail(ws) {
  const posSum = ws.reduce((s, w) => s + Math.max(0, Number(w.balance || 0)), 0);
  const cards = ws.map((w) => {
    const lk = walletLook(w);
    const bal = Number(w.balance || 0);
    const pct = posSum > 0 && bal > 0 ? Math.round((bal / posSum) * 100) : 0;
    return h('button', { type: 'button', class: 'wcard', style: `--wh:${lk.h};--wp:${Math.min(100, Math.max(pct, bal > 0 ? 4 : 0))}%`, 'data-flash': '',
      onclick: () => { S.openWallets.add(w.name); S.flipWallet = w.name; if (S.viewKey) S.viewKey.wallets = null; go('wallets'); } },
      h('span', { class: 'wc-head' },
        h('span', { class: 'wc-ico', 'aria-hidden': 'true' }, svgIcon(lk.ico, 14)),
        pct > 0 ? h('span', { class: 'wc-pct num' }, pct + '%') : null),
      h('span', { class: 'wc-name' }, w.name),
      tw('w:' + w.name, bal, 'wc-bal num bal' + (bal < 0 ? ' neg' : '')),
      h('span', { class: 'wc-bar', 'aria-hidden': 'true' }, h('i', null)));
  });
  return h('section', null,
    h('div', { class: 'sec-head' }, h('h2', null, 'กระเป๋า'),
      h('button', { class: 'link', type: 'button', onclick: () => go('wallets') }, 'จัดการ', uiIcon('chevR', 15))),
    h('div', { class: 'rail' }, cards));
}

function incomeCatsFor(sm) {
  if (sm && Array.isArray(sm.incomeByCategory)) return sm.incomeByCategory;
  const m = sm && sm.month;
  if (!m) return [];
  const L = deriveListFor(m);
  const src = (L && Array.isArray(L.items)) ? L.items : ((S.boot && S.boot.recent) || []);
  const map = {};
  for (const t of src) {
    if (t.type !== 'Income' || normDT(t.dateTime).slice(0, 7) !== m) continue;
    const cat = t.category || 'อื่น ๆ';
    map[cat] = round2((map[cat] || 0) + Number(t.amount || 0));
  }
  return Object.keys(map).map((k) => ({ category: k, amount: map[k] })).sort((a, z) => z.amount - a.amount);
}

// สรุปเดือน: กระดาษไขเขียนแบบโปร่งแสง + เสาวัดระดับแนวตั้ง (แตะเสาหมวดเพื่อดูยอดและไฮไลต์เชื่อมกับไทม์ไลน์ล่าสุดด้านล่าง)
function monthCard(sm) {
  if (!sm || !sm.month) return null;
  const [, mo] = sm.month.split('-').map(Number);
  const mode = S.homeMonthMode === 'Income' ? 'Income' : 'Expense';
  const isInc = mode === 'Income';
  const cats = isInc ? incomeCatsFor(sm) : (sm.expenseByCategory || []);
  const tot = cats.reduce((s, c) => s + c.amount, 0) || 1;
  const top = cats.slice(0, 5);
  const restCats = cats.slice(5);
  const rest = round2(restCats.reduce((s, c) => s + c.amount, 0));
  const segs = top.map((c) => ({ name: c.category, amount: c.amount, hue: catHue(c.category), match: [c.category] }));
  if (rest > 0) segs.push({ name: 'อื่น ๆ', amount: rest, hue: null, match: restCats.map((c) => c.category) });
  const maxAmt = segs.reduce((m, s) => Math.max(m, s.amount), 0) || 1;
  const monthName = TH_MONTHS_FULL[mo - 1];
  const baseEye = `${monthName} · ${isInc ? 'รับเข้า' : 'ใช้ไป'}`;

  const eyeText = h('span', null, baseEye);
  const fDot = h('span', { class: 'm-fdot', hidden: true, 'aria-hidden': 'true' });
  const clearBtn = h('button', { type: 'button', class: 'm-clear', hidden: true, onclick: () => focusHomeCat(null) }, 'ทั้งหมด');
  const oneAmt = h('span', { class: 'bal' + (isInc ? ' pos' : '') }, '');
  const oneWrap = h('div', { class: 'm-big m-big-one num' }, h('small', null, '฿'), oneAmt);
  const totalVal = Number(isInc ? sm.incomeTotal : sm.expenseTotal) || 0;
  const allWrap = h('div', { class: 'm-big m-big-all num', 'data-flash': '' }, h('small', null, '฿'), tw(isInc ? 'inc' : 'exp', totalVal, isInc ? 'pos bal' : 'bal'));
  const modeBtn = h('button', {
    type: 'button', class: 'm-mode-btn num', 'aria-pressed': String(isInc),
    'aria-label': isInc ? 'สลับไปดูสรุปรายจ่าย' : 'สลับไปดูสรุปรายรับ',
    'data-flash': '',
    onclick: () => {
      buzz(6);
      S.homeMonthMode = isInc ? 'Expense' : 'Income';
      render();
    }
  }, isInc
    ? ['จ่าย ', h('span', { class: 'm-mode-val bal' }, money(Number(sm.expenseTotal || 0)))]
    : ['รับ +', h('span', { class: 'pos bal' }, money(Number(sm.incomeTotal || 0)))]);

  const sec = h('section', { class: 'vellum month' + (isInc ? ' is-income' : ''), 'data-month-name': monthName, 'data-mode': mode },
    h('div', { class: 'm-top' },
      h('div', null,
        h('div', { class: 'm-eyebrow' }, fDot, eyeText, clearBtn),
        h('div', { class: 'm-big-wrap' }, allWrap, oneWrap)),
      modeBtn),
    cats.length ? [
      h('div', { class: 'm-stage', style: `--cols:${segs.length}` },
        segs.map((s, idx) => {
          const pct = Math.round(s.amount / tot * 100);
          const barH = Math.max(16, Math.round((s.amount / maxAmt) * 84));
          return h('button', {
            type: 'button', class: 'm-pil', 'data-seg': s.name, 'aria-pressed': 'false',
            onclick: () => focusHomeCat(s)
          },
          h('span', { class: 'm-pct num' }, pct + '%'),
          h('span', { class: 'm-track', 'aria-hidden': 'true' },
            h('i', { class: 'm-col' + (s.hue === null ? ' rest' : ''), style: `--ch:${barH}px;--pi:${idx};` + (s.hue === null ? '' : `--h:${s.hue}`) })),
          h('span', { class: 'm-lbl' }, s.name),
          h('span', { class: 'm-val num bal' }, money(s.amount)));
        })),
      h('p', { class: 'm-hint' }, 'แตะแท่งหมวดเพื่อเชื่อมดูรายการล่าสุด')
    ] : h('p', { class: 'muted' }, isInc ? 'ยังไม่มีรายรับเดือนนี้' : 'ยังไม่มีรายจ่ายเดือนนี้'));
  sec._refs = { eyeText, fDot, clearBtn, oneAmt, oneWrap, tot, monthName, mode, baseEye };
  return sec;
}

// เชื่อมโยงเสาหมวดใน "สรุปเดือน" กับไทม์ไลน์ "ล่าสุด" (ปรับคลาสบน DOM ตรง ๆ ไม่วาดหน้าใหม่ = 0 layout thrash)
function focusHomeCat(seg) {
  const sec = $('#v-home .vellum.month');
  const tl = $('#v-home .recent-tl');
  if (!sec || !sec._refs) return;
  const cur = sec.dataset.focus || '';
  const next = seg && seg.name !== cur ? seg : null;
  buzz(6);
  const { eyeText, fDot, clearBtn, oneAmt, oneWrap, tot, monthName, mode, baseEye } = sec._refs;
  const matchType = mode || sec.dataset.mode || 'Expense';
  sec.dataset.focus = next ? next.name : '';
  sec.classList.toggle('is-focused', !!next);
  sec.querySelectorAll('.m-pil').forEach((b) => {
    const on = !!(next && b.dataset.seg === next.name);
    b.classList.toggle('is-sel', on);
    b.setAttribute('aria-pressed', String(on));
  });
  if (next) {
    const pct = Math.round(next.amount / tot * 100);
    eyeText.textContent = `${next.name} · ${pct}% ของเดือน`;
    fDot.hidden = false;
    fDot.className = 'm-fdot' + (next.hue === null ? ' rest' : '');
    if (next.hue !== null) fDot.style.setProperty('--h', next.hue);
    clearBtn.hidden = false;
    oneAmt.textContent = money(next.amount);
    springEl(oneWrap, [{ transform: 'translate3d(0, 4px, 0)', opacity: .55 }, { transform: 'none', opacity: 1 }], 240);
  } else {
    eyeText.textContent = baseEye || `${monthName} · ใช้ไป`;
    fDot.hidden = true;
    clearBtn.hidden = true;
  }
  if (!tl) return;
  const chip = tl.querySelector('.tl-fchip');
  const none = tl.querySelector('.tl-none');
  const rows = [...tl.querySelectorAll('.tl-row')];
  if (!next) {
    tl.classList.remove('is-filtering');
    rows.forEach((r) => r.classList.remove('is-match'));
    if (chip) chip.hidden = true;
    if (none) none.hidden = true;
    return;
  }
  const set = new Set(next.match || [next.name]);
  let hits = 0;
  tl.classList.add('is-filtering');
  rows.forEach((r) => {
    const ok = r.dataset.type === matchType && set.has(r.dataset.cat);
    r.classList.toggle('is-match', ok);
    if (ok) hits++;
  });
  if (chip) {
    chip.hidden = false;
    chip.replaceChildren(
      h('span', { class: 'm-fdot' + (next.hue === null ? ' rest' : ''), style: next.hue === null ? null : `--h:${next.hue}` }),
      `${next.name} ×`);
  }
  if (none) none.hidden = hits > 0;
}

// ล่าสุด (หน้าภาพรวม): ไทม์ไลน์ลอยโปร่งแสงไร้กรอบใหญ่ เชื่อมจุดสีตามหมวด
// ------------------------------------------------------------ insight: บิลประจำ + คาดการณ์สิ้นเดือน (algorithm อยู่ใน insight.js)
// ข้อมูลที่ใช้เรียน = เดือนนี้ (รวม op ที่ยังไม่ยืนยัน) + 12 เดือนก่อนหน้า (S.lists ถ้ามี ไม่งั้น S.hist ที่เก็บแบบย่อใน localStorage)
const HIST_MONTHS = 12;
const HIST_TTL = 6 * 3600e3;   // ดึงประวัติใหม่ทุก 6 ชม. (เดือนที่จบแล้วแทบไม่เปลี่ยน)
const histPack = (t) => [t.id, normDT(t.dateTime), t.type, t.category || '', Number(t.amount) || 0, t.wallet || '', t.toWallet || '', t.note || '', t.source === 'legacy' ? 1 : 0];
const histUnpack = (a) => ({ id: a[0], dateTime: a[1], type: a[2], category: a[3], amount: a[4], wallet: a[5], toWallet: a[6], note: a[7], source: a[8] ? 'legacy' : '' });
let histLoading = false;
async function ensureHistory() {
  if (!S.cfg || histLoading || !navigator.onLine) return;
  const cm = curMonth();
  if (S.hist && S.hist.cur === cm && Date.now() - S.hist.at < HIST_TTL) return;
  histLoading = true;
  const months = Array.from({ length: HIST_MONTHS }, (_, i) => shiftMonth(cm, -(i + 1)));
  try {
    const got = {};
    let r = null;
    try { r = await api('listTransactions', { months, limit: 500 }); } catch (e) { if (e.offline || /Token ไม่ถูกต้อง|unauthorized/i.test(e.message)) throw e; }
    if (r && r.months) months.forEach((m) => { got[m] = (r.months[m] && r.months[m].items) || []; });
    else for (const m of months) got[m] = (await api('listTransactions', { month: m, limit: 500 })).items || [];   // backend เก่า: ทีละเดือน
    S.hist = { cur: cm, at: Date.now(), months: Object.fromEntries(months.map((m) => [m, got[m].filter((t) => !t.deleted).map(histPack)])) };
    LS.set('ttm_hist', S.hist);
    if (S.view === 'home') render({ bg: true });
    warmGuess();
  } catch (e) { /* ลองใหม่ตอนซิงค์รอบหน้า */ } finally { histLoading = false; }
}
// ลายเซ็นเฉพาะข้อมูลรายการที่ใช้เรียน (ไม่พ่วง S.month / presetsLocal / notBill เพื่อไม่ให้ rebuild ML โมเดลทิ้งเปล่า ๆ)
function histDataSig(cm) {
  const L0 = S.lists[cm];
  const ops = S.ops.map((o) => oid(o) + ':' + o.kind + (o.confirmed || 0)).join(',');
  const prev = Array.from({ length: HIST_MONTHS }, (_, i) => {
    const L = S.lists[shiftMonth(cm, -(i + 1))];
    return L ? oid(L.data) + ':' + L.epoch : '0';
  }).join('.');
  return [cm, oid(S.hist), L0 ? oid(L0.data) + ':' + L0.epoch : oid(S.server) + ':' + S.serverEpoch, ops, prev].join('|');
}
// ลายเซ็นของข้อมูลที่การ์ดคาดการณ์ใช้ (ใส่ใน viewSig ของหน้าภาพรวม ไม่งั้นโหลดประวัติหรือแก้เดือนเก่าเสร็จแล้วหน้าไม่อัปเดต)
function homeDataSig() {
  return histDataSig(curMonth()) + '/' + ymdOf(new Date()) + '/' + S.notBill.join(',');
}
// รายการทั้งหมดที่ใช้เรียน (เดือนนี้ + 12 เดือนก่อน) คืน array เดิมถ้าข้อมูลไม่เปลี่ยน (insight + ผู้ช่วยตอนจดใช้ร่วมกัน)
let histMemo = { key: '', items: [] };
function historyItems() {
  if (!S.boot) return [];
  const cm = curMonth();
  const key = histDataSig(cm);
  if (histMemo.key === key) return histMemo.items;
  const items = [];
  const cur = deriveListFor(cm);
  if (cur) items.push(...cur.items);
  else items.push(...(S.boot.recent || []).filter((t) => normDT(t.dateTime).slice(0, 7) === cm));
  const ops = liveOps(0);
  for (let i = 1; i <= HIST_MONTHS; i++) {
    const m = shiftMonth(cm, -i);
    if (S.lists[m]) items.push(...deriveListFor(m).items);
    else if (S.hist && S.hist.months && S.hist.months[m]) {
      const box = { items: S.hist.months[m].map(histUnpack) };
      for (const op of ops) eachTx(op, (t, s) => txIntoList(box, m, t, s));
      items.push(...box.items);
    }
  }
  histMemo = { key, items };
  return items;
}
let insMemo = { key: '', val: null };
function insightData(avail) {
  if (!S.boot) return null;
  const today = ymdOf(new Date());
  const ws = wallets();
  const items = historyItems();
  const key = [oid(items), today, avail, ws.map((w) => w.name + ':' + w.type).join(','), S.notBill.join(',')].join('|');
  if (insMemo.key === key) return insMemo.val;
  let val = null;
  try {
    const rows = insRows(items, ws.filter((w) => w.type === 'Savings').map((w) => w.name));
    val = insForecast(rows, today, avail, S.notBill);
  } catch (e) { console.error(e); }
  insMemo = { key, val };
  return val;
}

const DOW_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
function billStatus(r) {
  if (r.paid) return [r.sign < 0 ? 'จ่ายแล้ว' : 'เข้าแล้ว', 'done'];
  const d = r.daysUntil;
  if (d === 0) return ['วันนี้', 'soon'];
  if (d === 1) return ['พรุ่งนี้', 'soon'];
  if (d > 1) return [`อีก ${d} วัน`, d <= 3 ? 'soon' : ''];
  return [r.sign < 0 ? `ยังไม่เห็นจด (เลยมา ${-d} วัน)` : `ยังไม่เข้า (เลยมา ${-d} วัน)`, 'late'];
}
function billRow(r) {
  const [st, stCls] = billStatus(r);
  const hue = r.type === 'Transfer' ? null : catHue(r.cat);
  const key = r.type === 'Transfer' ? 'transfer' : catIconKey(r.cat);
  const ico = h('span', { class: 'tl-ico ' + r.type.toLowerCase(), 'aria-hidden': 'true', style: hue === null ? null : `--h:${hue}` });
  if (key) ico.append(svgIcon(key, 16)); else ico.append(catInitial(r.cat));
  const sure = r.conf >= INS_TRUST;
  const sub = [`ราววันที่ ${r.dom}`, `เจอ ${r.months} เดือน`];
  if (!sure) sub.push('ยังไม่ชัวร์ ไม่นับในงบ');
  const kids = [ico,
    h('span', { class: 'fb-t1' }, r.name),
    h('span', { class: 'fb-t2' }, sub.join(' · ')),
    h('span', { class: 'fb-r' },
      h('span', { class: 'fb-a num bal ' + (r.sign > 0 ? 'pos' : '') }, (r.sign > 0 ? '+' : '') + money(r.paid ? r.paid.amount : r.amount)),
      h('span', { class: 'fb-st ' + stCls }, st))];
  // ไม่ใช่บิล: แอพเดาผิด กดแล้วไม่นับเป็นรายการประจำ (กลับไปนับเป็นใช้จ่ายทั่วไป) มีเอาคืนใน toast และท้ายการ์ด
  const nb = h('button', { type: 'button', class: 'fb-x', 'aria-label': `${r.name} ไม่ใช่รายการประจำ`, title: 'ไม่ใช่รายการประจำ',
    onclick: () => { buzz(6); setNotBill(r.key, true); toast(`ไม่นับ ${r.name} เป็นรายการประจำแล้ว`, { label: 'เอาคืน', fn: () => setNotBill(r.key, false) }); } }, uiIcon('close', 14));
  // แตะบิลที่ยังไม่จ่าย = เปิดแผ่นจดที่กรอกให้แล้ว (โอนย้ายกรอกแบบนี้ไม่ได้ เลยเป็นแถวเฉย ๆ)
  if (!r.paid && r.type !== 'Transfer') {
    return h('li', { class: 'fb-li' }, h('button', { type: 'button', class: 'fb-row', onclick: () => {
      buzz(6);
      openEntry(null, { preset: { type: r.type, category: r.cat, label: r.note, amount: r.amount, wallet: r.wallet }, plain: true });
    } }, kids), nb);
  }
  return h('li', { class: 'fb-li' }, h('div', { class: 'fb-row' + (r.paid ? ' is-done' : '') }, kids), nb);
}
function setNotBill(key, on) {
  const s = new Set(S.notBill);
  if (on) s.add(key); else s.delete(key);
  S.notBill = [...s];
  LS.set('ttm_notbill', S.notBill);
  render({ bg: true });
}
// การ์ด "คาดการณ์สิ้นเดือน": ตัวเลขหลัก + ที่มาของตัวเลข + วันไหนมักใช้เยอะ + รายการประจำ
function forecastCard(avail) {
  const f = insightData(avail);
  if (!f) return null;
  const now = new Date();
  const monthName = TH_MONTHS_FULL[now.getMonth()];
  const head = (chip) => h('div', { class: 'm-top' },
    h('div', { class: 'm-eyebrow' }, h('span', null, `คาดการณ์สิ้น${monthName}`)), chip);
  const els = [];
  if (f.learning) {
    els.push(head(h('span', { class: 'fc-chip' }, 'กำลังเรียนรู้')),
      h('p', { class: 'fc-learn' }, `จดมาแล้ว ${f.days} วัน ขออีกสัก ${Math.max(1, INS_MIN_DAYS - f.days)} วัน แล้วจะเริ่มเดาได้ว่าสิ้นเดือนน่าจะเหลือเท่าไหร่`));
  } else {
    const acc = f.tune.err === null ? 'กำลังเรียนรู้' : f.tune.err > 0.5 ? 'ยังเดาได้หยาบ ๆ' : `แม่น ±${Math.max(1, Math.round(f.tune.err * 100))}%`;
    const neg = f.end < 0;
    els.push(head(h('span', { class: 'fc-chip' + (f.tune.err !== null && f.tune.err <= 0.5 ? ' ok' : '') }, acc)),
      h('div', { class: 'fc-big num' + (neg ? ' neg' : '') },
        h('span', { class: 'fc-lbl' }, neg ? 'อาจขาด' : 'น่าจะเหลือ'), h('small', null, '฿'), tw('fcend', Math.abs(f.end), 'bal')),
      h('p', { class: 'fc-sub' }, neg ? 'ถ้าใช้แบบที่ผ่านมา เงินที่ใช้ได้อาจไม่พอถึงสิ้นเดือน' : 'ถ้ายังใช้จ่ายแบบที่ผ่านมา'));
    const line = (label, v, cls) => h('li', null, h('span', null, label), h('b', { class: 'num bal ' + (cls || '') }, v));
    els.push(h('ul', { class: 'fc-flow' },
      line('ใช้ได้ตอนนี้', money(f.avail)),
      f.billsSum ? line(`บิลประจำที่ยังไม่จ่าย (${f.bills.length})`, '−' + money(f.billsSum), 'neg') : null,
      f.incomeSum ? line('รายรับประจำที่รอเข้า', '+' + money(f.incomeSum), 'pos') : null,
      line(`ใช้จ่ายทั่วไปอีก ${f.daysLeft} วัน (~${money(f.perDay)}/วัน)`, '−' + money(f.disc), 'neg')));
    // วันไหนมักใช้เยอะ: ค่าที่โมเดลเรียนได้ (ข้อมูลน้อย = แท่งเท่ากันหมด เพราะยังเชื่อค่าเฉลี่ยรวม)
    if (f.days >= 28) {
      const mx = Math.max(...f.fit.f, 1);
      const td = now.getDay();
      els.push(h('h3', { class: 'fc-h3' }, 'วันไหนมักใช้เยอะ'), h('div', { class: 'fc-week', 'aria-label': 'วันที่มักใช้เงินเยอะ' },
        f.fit.f.map((v, k) => h('span', { class: 'fc-wd' + (k === td ? ' is-today' : '') },
          h('i', { style: `--v:${Math.max(0.06, v / mx).toFixed(3)}` }),
          h('b', null, DOW_SHORT[k])))));
    }
  }
  if (f.rec.length) {
    els.push(h('h3', { class: 'fc-h3' }, 'รายการประจำที่เจอ'),
      h('ul', { class: 'fc-bills' }, f.rec.map(billRow)));
  }
  if (f.hidden && f.hidden.length) {
    els.push(h('div', { class: 'fc-hidden' }, h('span', null, 'ไม่นับเป็นรายการประจำ:'),
      f.hidden.map((x) => h('button', { type: 'button', class: 'chip', 'aria-label': `นับ ${x.name} เป็นรายการประจำอีกครั้ง`,
        onclick: () => { buzz(6); setNotBill(x.key, false); } }, x.name, ' ↺'))));
  }
  els.push(h('p', { class: 'fc-foot' }, f.learning
    ? 'ยิ่งจดนาน ยิ่งเดาแม่น'
    : f.tune.err === null
      ? `เรียนจาก ${f.days} วันที่จด · จดครบสัก 2 เดือนจะเริ่มวัดความแม่นได้`
      : `เรียนจาก ${f.days} วันที่จด · ลองทายย้อนหลัง ${f.tune.tests} ครั้งแล้วเลือกวิธีที่แม่นสุด`));
  return h('section', { class: 'vellum fc' + (f.learning ? ' is-learning' : '') }, els);
}

function recentSection(items) {
  const list = items.slice(0, 6);
  const fchip = h('button', { type: 'button', class: 'tl-fchip', 'aria-label': 'ล้างตัวกรองหมวด', hidden: true, onclick: () => focusHomeCat(null) });
  const noneRow = h('div', { class: 'tl-none', hidden: true },
    h('span', null, 'หมวดนี้ไม่มีใน 6 รายการล่าสุด'),
    h('button', { type: 'button', class: 'link', onclick: () => go('list') }, 'ดูในหน้ารายการ', uiIcon('chevR', 14)));
  return h('section', { class: 'recent-tl' },
    h('div', { class: 'tl-head' },
      h('div', { class: 'tl-head-l' }, h('h2', null, 'ล่าสุด'), fchip),
      h('button', { class: 'link', type: 'button', onclick: () => go('list') }, 'ดูทั้งหมด', uiIcon('chevR', 15))),
    noneRow,
    list.length ? h('ul', { class: 'tl-list' }, list.map((t) => tlItem(t)))
      : h('p', { class: 'tl-empty' }, 'ยังไม่มีรายการ กดปุ่มหลุมดำเพื่อเริ่ม'));
}

function tlItem(t) {
  const sign = t.type === 'Expense' ? '−' : t.type === 'Income' ? '+' : '';
  const cls = t.type === 'Expense' ? 'neg' : t.type === 'Income' ? 'pos' : '';
  const title = t.type === 'Transfer'
    ? `${t.wallet || 'ไม่ระบุ'} ไป ${t.toWallet || 'ไม่ระบุ'}`
    : (t.note || t.category);
  const meta = [];
  if (t.type === 'Transfer') meta.push(t.category);
  else meta.push(t.subCategory ? `${t.category} / ${t.subCategory}` : t.category);
  meta.push(t.source === 'legacy' ? 'ประวัติเดิม' : t.wallet);
  if (t.type === 'Expense' && share(t) !== Number(t.amount)) meta.push(`ส่วนของฉัน ${money(share(t))}`);
  const timeStr = (t.dateTime && t.source !== 'legacy') ? normDT(t.dateTime).slice(11, 16) : '';
  const status = t.queued ? 'รอส่ง' : t.pending ? 'กำลังบันทึก' : null;
  const pendCls = !t.queued && t.pending ? 'pend sending' : 'pend';
  const busy = t.pending || t.queued;
  const hue = t.type === 'Transfer' ? null : catHue(t.category);
  const kind = (t.type || '').toLowerCase();
  const key = t.type === 'Transfer' ? 'transfer' : catIconKey(t.category);
  const ico = h('span', { class: 'tl-ico ' + kind, 'aria-hidden': 'true', style: hue === null ? null : `--h:${hue}` });
  if (key) ico.append(svgIcon(key, 16));
  else ico.append(catInitial(t.category));
  return h('li', {
    class: 'tl-row' + (busy ? ' is-pending' : ''),
    'data-txk': txKey(t), 'data-cat': t.category || '', 'data-type': t.type || '',
    style: hue === null ? null : `--h:${hue}`
  },
  h('i', { class: 'tl-node' + (hue === null ? ' tr' : ''), 'aria-hidden': 'true' }),
  h('button', { type: 'button', class: 'tl-card', onclick: () => openEntry(t) },
    ico,
    h('span', { class: 'tl-t1' }, title),
    h('span', { class: 'tl-t2' }, status ? h('span', { class: pendCls }, status) : null, meta.filter(Boolean).join(' · ')),
    h('span', { class: 'tl-r' },
      h('span', { class: 'tl-a num bal ' + cls }, sign + money(t.amount)),
      timeStr ? h('span', { class: 'tl-time num' }, timeStr) : null)));
}

function txBadge(t) {
  const kind = (t.type || '').toLowerCase();
  const key = t.type === 'Transfer' ? 'transfer' : catIconKey(t.category);
  const box = h('span', { class: 'tx-ico ' + kind, 'aria-hidden': 'true', style: t.type === 'Transfer' ? null : `--h:${catHue(t.category)}` });
  if (key) box.append(svgIcon(key, 17));
  else box.append(catInitial(t.category));
  return box;
}

function txItem(t, opts) {
  const sign = t.type === 'Expense' ? '−' : t.type === 'Income' ? '+' : '';
  const cls = t.type === 'Expense' ? 'neg' : t.type === 'Income' ? 'pos' : '';
  const title = t.type === 'Transfer'
    ? `${t.wallet || 'ไม่ระบุ'} ไป ${t.toWallet || 'ไม่ระบุ'}`
    : (t.note || t.category);
  const meta = [];
  if (t.type === 'Transfer') meta.push(t.category);
  else { meta.push(t.subCategory ? `${t.category} / ${t.subCategory}` : t.category); }
  meta.push(t.source === 'legacy' ? 'ประวัติเดิม' : t.wallet);
  if (t.dateTime && t.source !== 'legacy') meta.push(normDT(t.dateTime).slice(11, 16));
  if (t.type === 'Expense' && share(t) !== Number(t.amount)) meta.push(`ส่วนของฉัน ${money(share(t))}`);
  const status = t.queued ? 'รอส่ง' : t.pending ? 'กำลังบันทึก' : null;
  const pendCls = !t.queued && t.pending ? 'pend sending' : 'pend';
  const busy = t.pending || t.queued;
  const li = h('li', { class: (busy ? 'is-pending' : '') + (opts && opts.del ? ' has-del' : '') || null, 'data-txk': txKey(t) },
    h('button', { class: 'tx', type: 'button', onclick: () => { if (!li.classList.contains('removing')) openEntry(t); } },
      txBadge(t),
      h('span', { class: 't1' }, title),
      h('span', { class: 'a num bal ' + cls }, sign + money(t.amount)),
      h('span', { class: 't2' }, status ? h('span', { class: pendCls }, status) : null, meta.filter(Boolean).join(' · '))));
  if (opts && opts.del && !busy && !String(t.id || '').startsWith('tmp-')) li.append(delButton(t, li));
  return li;
}
// ปุ่มลบข้างรายการ: กดครั้งแรกเป็น "ลบ?" กดซ้ำภายใน 3 วิถึงจะลบจริง (กันนิ้วลั่น) แล้วยังกดเลิกทำได้อีก
const TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7"/></svg>';
function delButton(t, li) {
  const label = 'ลบรายการ ' + (t.note || t.category || '');
  const b = h('button', { type: 'button', class: 'tx-del', 'aria-label': label });
  b.innerHTML = TRASH;
  let timer = null, deleting = false;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (deleting) return;
    if (!b.classList.contains('arm')) {
      buzz(8);
      b.classList.add('arm'); b.textContent = 'ลบ?'; b.setAttribute('aria-label', 'แตะอีกครั้งเพื่อยืนยันการลบ');
      timer = setTimeout(() => { b.classList.remove('arm'); b.innerHTML = TRASH; b.setAttribute('aria-label', label); if (S.deferRender && !isEditingMain()) render({ bg: true }); }, 3000);
      return;
    }
    deleting = true; b.disabled = true; b.classList.remove('arm');
    clearTimeout(timer);
    li.classList.add('removing');
    setTimeout(() => deleteTx(t), reduceMotion() ? 0 : 200);
  });
  return b;
}

// ------------------------------------------------------------ list (+ ค้นหา)
const SEARCH_MONTHS = 12;
const share = (t) => Number(t.myShare !== undefined && t.myShare !== null && t.myShare !== '' ? t.myShare : t.amount) || 0;
// ค้นหา: ตัดวรรณยุกต์/เว้นวรรคก่อนเทียบ (guess.js) แล้วยอมให้สะกดผิดได้นิดหน่อย  0 = ตรง, 1 = ใกล้เคียง, -1 = ไม่ตรง
const TX_HAY = new WeakMap();
function txMatches(t, words) {
  let hay = TX_HAY.get(t);
  if (hay === undefined) {
    hay = gsNorm([t.note, t.category, t.subCategory, t.wallet, t.toWallet, TYPE_LABEL[t.type], String(t.amount), money(t.amount)].filter(Boolean).join(' '));
    TX_HAY.set(t, hay);
  }
  return gsMatch(words, hay);
}
function matchesListFilters(t) {
  if (S.typeFilter !== 'all' && t.type !== S.typeFilter) return false;
  if (S.walletFilter && t.wallet !== S.walletFilter && t.toWallet !== S.walletFilter) return false;
  if (S.catFilter && (t.category || '') !== S.catFilter) return false;
  return true;
}
function listCategoryOptions(items) {
  const set = new Set();
  const cats = (S.boot && S.boot.categories) || [];
  for (const c of cats) {
    if (S.typeFilter === 'all' || c.type === S.typeFilter) set.add(c.category);
  }
  for (const t of (items || [])) {
    if ((S.typeFilter === 'all' || t.type === S.typeFilter) && t.category) set.add(t.category);
  }
  if (S.catFilter) set.add(S.catFilter);
  return [...set].sort((a, z) => a.localeCompare(z, 'th'));
}
function syncListSubfilters(items) {
  const row = $('#v-list .list-subfilters');
  if (!row) return;
  const wSel = row.querySelector('[data-sf="wallet"]');
  const cSel = row.querySelector('[data-sf="cat"]');
  const clr = row.querySelector('.sf-clear');
  if (wSel) {
    const names = walletNames();
    if (S.walletFilter && !names.includes(S.walletFilter)) names.push(S.walletFilter);
    wSel.replaceChildren(
      h('option', { value: '' }, 'ทุกกระเป๋า'),
      ...names.map((n) => h('option', { value: n }, n)));
    wSel.value = S.walletFilter;
    wSel.classList.toggle('is-active', !!S.walletFilter);
  }
  if (cSel) {
    const cats = listCategoryOptions(items);
    cSel.replaceChildren(
      h('option', { value: '' }, 'ทุกหมวด'),
      ...cats.map((c) => h('option', { value: c }, c)));
    cSel.value = S.catFilter;
    cSel.classList.toggle('is-active', !!S.catFilter);
  }
  if (clr) clr.hidden = !(S.walletFilter || S.catFilter);
}
function groupByDay(items) {
  const groups = [];
  for (const t of items) {
    const d = normDT(t.dateTime).slice(0, 10);
    if (!groups.length || groups[groups.length - 1].d !== d) groups.push({ d, items: [] });
    groups[groups.length - 1].items.push(t);
  }
  const days = groups.map((g) => {
    const dayExp = round2(g.items.filter((t) => t.type === 'Expense').reduce((s, t) => s + share(t), 0));
    const dayInc = round2(g.items.filter((t) => t.type === 'Income').reduce((s, t) => s + Number(t.amount || 0), 0));
    const y = g.d.slice(0, 4) !== String(new Date().getFullYear()) ? ' ' + g.d.slice(0, 4) : '';
    const lead = g.items.find((t) => t.type === 'Expense') || g.items[0];
    const hue = lead && lead.type !== 'Transfer' ? catHue(lead.category) : null;
    const sums = (dayExp || dayInc) ? h('span', { class: 'day-sums' },
      dayInc ? h('span', { class: 'day-inc num' }, 'รับ +', h('span', { class: 'pos bal' }, money(dayInc))) : null,
      dayExp ? h('span', { class: 'day-exp num' }, 'จ่าย ', h('span', { class: 'bal' }, money(dayExp))) : null) : null;
    return h('section', { class: 'dream-day', id: 'day-' + g.d, style: hue === null ? null : `--h:${hue}` },
      h('i', { class: 'dd-node', 'aria-hidden': 'true' }),
      h('div', { class: 'day-bloom' },
        h('span', { class: 'day-meta' }, h('span', { class: 'day-lbl' }, dayLabel(g.d) + y), h('span', { class: 'day-cnt num' }, `${g.items.length}`)),
        sums),
      h('div', { class: 'dd-card' },
        h('ul', { class: 'tx-list' }, g.items.map((t) => txItem(t, { del: true })))));
  });
  return [h('div', { class: 'dream-stream' }, ...days)];
}

const LIST_FILTERS = [['all', 'ทั้งหมด'], ['Expense', 'รายจ่าย'], ['Income', 'รายรับ'], ['Transfer', 'โอนย้าย']];

function renderList() {
  const el = $('#v-list');
  const [yy, mm] = S.month.split('-').map(Number);
  const head = h('header', { class: 'v-head month-nav' },
    h('div', null,
      h('div', { class: 'eyebrow' }, 'รายการ · ' + yy),
      h('strong', { class: 'v-title' }, TH_MONTHS_FULL[mm - 1])),
    h('div', { class: 'mn-btns' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'เดือนก่อน', onclick: () => moveMonth(-1) }, uiIcon('chevL', 20)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'เดือนถัดไป', onclick: () => moveMonth(1) }, uiIcon('chevR', 20))));
  // 24 ฤดูย่อยของโลก + แสงแดดจริงในไทย: พับเป็นแถบ 1 บรรทัดไว้เป็นค่าเริ่มต้น (ไม่แย่งพื้นที่รายการ) แตะเพื่ออ่านเกร็ดธรรมชาติ
  const now = new Date(), sky = skyTonight(now), st = sky.solarTerm, sl = solarLight(now, sky.sun);
  const solarStrip = h('details', { class: 'almanac-strip' },
    h('summary', null,
      h('span', { class: 'al-ico', 'aria-hidden': 'true' }, uiIcon('leaf', 15)),
      h('span', { class: 'al-name' }, st.th),
      h('span', { class: 'al-dl num' }, `กลางวัน ${st.dlText}`),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 14))),
    h('div', { class: 'al-body' },
      h('div', { class: 'al-meta num' }, `ดวงอาทิตย์ ${st.lon}° · แกนโลก ${String(st.dec).replace('-', '−')}° · ${sl.label}`),
      h('p', { class: 'al-note' }, st.note)));
  const input = h('input', { class: 'search-in', id: 'search', type: 'search', enterkeyhint: 'search', autocomplete: 'off',
    placeholder: 'ค้นหา เช่น grab, กาแฟ, 55', value: S.q || '', 'aria-label': 'ค้นหารายการ' });
  const clear = h('button', { type: 'button', class: 'search-x', 'aria-label': 'ล้างคำค้น', hidden: !S.q }, uiIcon('close', 16));
  input.addEventListener('input', () => { S.q = input.value; clear.hidden = !S.q; fillListResults(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  clear.addEventListener('click', () => { S.q = ''; input.value = ''; clear.hidden = true; fillListResults(); input.focus(); });
  const bar = h('div', { class: 'search' },
    h('span', { class: 'search-ico', 'aria-hidden': 'true' }, uiIcon('search', 18)), input, clear);
  const filters = h('div', { class: 'type-filters', role: 'group', 'aria-label': 'กรองตามประเภท' },
    LIST_FILTERS.map(([k, lbl]) => h('button', {
      type: 'button', class: 'tf-chip', 'aria-pressed': String(S.typeFilter === k),
      onclick: () => {
        if (S.typeFilter === k) return;
        buzz(5);
        S.typeFilter = k;
        filters.querySelectorAll('.tf-chip').forEach((b, idx) => b.setAttribute('aria-pressed', String(LIST_FILTERS[idx][0] === k)));
        S.viewKey = S.viewKey || {};
        S.viewKey.list = S.lastKey = viewSig('list');
        fillListResults();
      }
    }, lbl)));
  const saveListSig = () => {
    S.viewKey = S.viewKey || {};
    S.viewKey.list = S.lastKey = viewSig('list');
  };
  const wSel = h('select', {
    class: 'sf-sel', 'data-sf': 'wallet', 'aria-label': 'กรองตามกระเป๋า',
    onchange: (e) => { buzz(5); S.walletFilter = e.target.value; saveListSig(); fillListResults(); }
  });
  const cSel = h('select', {
    class: 'sf-sel', 'data-sf': 'cat', 'aria-label': 'กรองตามหมวด',
    onchange: (e) => { buzz(5); S.catFilter = e.target.value; saveListSig(); fillListResults(); }
  });
  const sfClear = h('button', {
    type: 'button', class: 'sf-clear', hidden: !(S.walletFilter || S.catFilter),
    onclick: () => { buzz(5); S.walletFilter = ''; S.catFilter = ''; saveListSig(); fillListResults(); }
  }, 'ล้าง');
  const subfilters = h('div', { class: 'list-subfilters', role: 'group', 'aria-label': 'กรองตามกระเป๋าและหมวด' }, wSel, cSel, sfClear);
  el.replaceChildren(head, solarStrip, bar, filters, subfilters, h('div', { id: 'list-results', class: 'list-results' }));
  return fillListResults();
}

// วาดเฉพาะผลลัพธ์ (ไม่แตะช่องค้นหา พิมพ์ไปเรื่อย ๆ คีย์บอร์ดจะไม่หุบ)
function fillListResults() {
  const box = $('#list-results');
  if (!box) return true;
  const q = (S.q || '').trim().toLowerCase();
  if (q) {
    const curL = deriveListFor(S.month);
    syncListSubfilters(curL ? curL.items : []);
    return fillSearch(box, gsWords(q));
  }
  S.list = deriveListFor(S.month);
  if (!S.list) {
    syncListSubfilters([]);
    if (S.listErr[S.month]) {
      box.replaceChildren(h('div', { class: 'card stack' }, h('p', { class: 'err' }, S.listErr[S.month]),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { delete S.listErr[S.month]; render(); loadList(S.month); } }, 'ลองใหม่')));
      return true;
    }
    box.replaceChildren(...skeleton('list'));
    return false;
  }
  const allItems = S.list.items;
  syncListSubfilters(allItems);
  if (!allItems.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('ledger', 22)), h('p', { class: 'muted' }, 'ไม่มีรายการในเดือนนี้')));
    return true;
  }
  const items = allItems.filter(matchesListFilters);
  if (!items.length) {
    const hasSub = !!(S.walletFilter || S.catFilter);
    const msg = hasSub ? 'ไม่มีรายการที่ตรงกับตัวกรอง' : `ไม่มีรายการประเภท${TYPE_LABEL[S.typeFilter] || ''}ในเดือนนี้`;
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('ledger', 22)),
      h('p', { class: 'muted' }, msg)));
    return true;
  }
  const baseForBars = (S.walletFilter || S.catFilter) ? items : allItems;
  const exp = round2(baseForBars.filter((t) => t.type === 'Expense').reduce((s, t) => s + share(t), 0));
  const inc = round2(baseForBars.filter((t) => t.type === 'Income').reduce((s, t) => s + Number(t.amount || 0), 0));
  const nodes = groupByDay(items);
  if (S.typeFilter === 'Income') nodes.unshift(dayBars(baseForBars, inc, 'Income'));
  else if (S.typeFilter === 'all') nodes.unshift(dayBars(baseForBars, exp, 'Expense', inc));
  else if (S.typeFilter === 'Expense') nodes.unshift(dayBars(baseForBars, exp, 'Expense'));
  box.replaceChildren(...nodes);
  return true;
}

// สวนก้านแสงรายวัน: งอกจากผิวน้ำสีประจำวัน แตะก้านแล้วเลื่อนไปวันนั้น
function dayBars(items, total, mode, extraInc) {
  const isInc = mode === 'Income';
  const [y, m] = S.month.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const per = Array(dim + 1).fill(0);
  for (const t of items) {
    if (isInc) {
      if (t.type === 'Income') per[Number(normDT(t.dateTime).slice(8, 10))] += Number(t.amount || 0);
    } else if (t.type === 'Expense') {
      per[Number(normDT(t.dateTime).slice(8, 10))] += share(t);
    }
  }
  const max = Math.max(1, ...per);
  const today = ymdOf(new Date());
  const days = [];
  for (let d = 1; d <= dim; d++) days.push(d);
  const avg = total / Math.max(1, S.month === curMonth() ? new Date().getDate() : dim);
  const metaKids = [`${items.length} รายการ`, h('br'), 'เฉลี่ย ', h('span', { class: 'bal' }, money(Math.round(avg))), '/วัน'];
  if (!isInc && extraInc > 0) {
    metaKids.push(h('br'), h('span', { class: 'pos' }, 'รับ +฿', h('span', { class: 'bal' }, money(extraInc))));
  }
  return h('section', { class: 'dream-garden' + (isInc ? ' is-income' : '') },
    h('div', { class: 'db-head' },
      h('div', null,
        h('span', { class: 'eyebrow' }, isInc ? 'รับทั้งเดือน' : 'ใช้ไปทั้งเดือน'),
        h('div', { class: 'm-big num' }, h('small', null, '฿'), tw((isInc ? 'linc:' : 'lexp:') + S.month, total, isInc ? 'pos bal' : 'bal'))),
      h('div', { class: 'db-meta num' }, ...metaKids)),
    h('div', { class: 'dg-meadow' },
      h('div', { class: 'db-bars', style: `--n:${dim}` }, days.map((d) => {
        const ymd = `${S.month}-${pad(d)}`;
        const v = per[d];
        return h('button', { type: 'button', class: 'db' + (ymd === today ? ' today' : '') + (v ? '' : ' zero'), style: `--v:${(v / max).toFixed(3)};--d:${d}`,
          'aria-label': `${d} ${TH_MONTHS[m - 1]} ${isInc ? 'รับ' : 'จ่าย'} ${money(v)}`,
          onclick: () => { const sec = document.getElementById('day-' + ymd); if (sec) { buzz(5); sec.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); springEl(sec, [{ transform: 'scale(.985)' }, { transform: 'scale(1)' }], 320); } else toast(`${d} ${TH_MONTHS[m - 1]} ${isInc ? 'ไม่มีรายรับ' : 'ไม่มีรายจ่าย'}`); } },
          h('i'));
      })),
      h('div', { class: 'dg-water', 'aria-hidden': 'true' })),
    h('div', { class: 'db-axis num', 'aria-hidden': 'true' }, h('span', null, '1'), h('span', null, String(Math.ceil(dim / 2))), h('span', null, String(dim))));
}

function fillSearch(box, words) {
  const scopeAll = S.searchScope === 'all';
  const months = scopeAll ? Array.from({ length: SEARCH_MONTHS }, (_, i) => shiftMonth(curMonth(), -i)) : [S.month];
  let exact = [], near = [];
  let missing = 0;
  for (const m of months) {
    const L = deriveListFor(m);
    if (!L) { missing++; continue; }
    for (const t of L.items) {
      if (!matchesListFilters(t)) continue;
      const r = txMatches(t, words);
      if (r === 0) exact.push(t); else if (r === 1) near.push(t);
    }
  }
  // เจอตรง ๆ = โชว์เฉพาะที่ตรง (มีปุ่มรวมที่สะกดใกล้เคียง)  ไม่เจอตรง ๆ = โชว์ที่สะกดใกล้เคียงเลย
  const useNear = !exact.length || S.searchNear;
  let items = useNear ? exact.concat(near) : exact;
  items.sort((a, z) => normDT(z.dateTime).localeCompare(normDT(a.dateTime)));
  const scope = h('div', { class: 'chips' },
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!scopeAll), onclick: () => { S.searchScope = 'month'; fillListResults(); } }, 'เฉพาะ ' + monthLabel(S.month)),
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(scopeAll), onclick: () => { S.searchScope = 'all'; loadSearchRange(); fillListResults(); } }, `ย้อนหลัง ${SEARCH_MONTHS} เดือน`));
  const exp = round2(items.filter((t) => t.type === 'Expense').reduce((s, t) => s + share(t), 0));
  const inc = round2(items.filter((t) => t.type === 'Income').reduce((s, t) => s + Number(t.amount || 0), 0));
  const summary = h('div', { class: 'dream-sum search-sum' },
    h('div', null, h('b', null, !exact.length && near.length ? `ไม่เจอตรง ๆ · ที่สะกดใกล้เคียง ${near.length} รายการ` : `พบ ${items.length} รายการ`),
      missing ? h('span', { class: 'muted loading-dots' }, ` กำลังโหลดอีก ${missing} เดือน`) : null,
      exact.length && near.length ? h('button', { type: 'button', class: 'chip near-chip', 'aria-pressed': String(!!S.searchNear),
        onclick: () => { S.searchNear = !S.searchNear; fillListResults(); } }, `รวมที่สะกดใกล้เคียง (${near.length})`) : null),
    items.length ? h('div', { class: 'num' },
      exp ? h('span', null, 'จ่ายรวม ', h('b', { class: 'neg bal' }, money(exp))) : null,
      inc ? h('span', null, 'รับรวม ', h('b', { class: 'pos bal' }, money(inc))) : null) : null);
  const shown = items.slice(0, 200);
  box.replaceChildren(scope, summary,
    ...(items.length ? groupByDay(shown) : [h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('search', 22)),
      h('p', { class: 'muted' }, scopeAll ? 'ไม่เจอรายการที่ตรงกัน' : 'ไม่เจอในเดือนนี้ ลองกด "ย้อนหลัง 12 เดือน"'))]),
    items.length > shown.length ? h('p', { class: 'muted' }, `แสดง 200 รายการล่าสุด พิมพ์คำค้นให้เจาะจงขึ้นเพื่อดูที่เหลือ`) :'');   // replaceChildren ไม่ข้าม null (จะขึ้นคำว่า null)
  return true;
}

let rangeLoading = false;
async function loadSearchRange() {
  if (rangeLoading) return;
  const months = Array.from({ length: SEARCH_MONTHS }, (_, i) => shiftMonth(curMonth(), -i)).filter((m) => !S.lists[m]);
  if (!months.length) return;
  rangeLoading = true;
  // backend เวอร์ชันใหม่: ขอทุกเดือนในคำขอเดียว (อ่านชีตรอบเดียว)
  const ep = S.epoch;
  try {
    const r = await api('listTransactions', { months, limit: 500 });
    if (r && r.months) {
      for (const m of months) if (r.months[m]) { S.lists[m] = { data: r.months[m], epoch: ep, dirty: ep < S.epoch }; delete S.listErr[m]; }
      saveLists();
      rangeLoading = false;
      if (S.view === 'list' && S.q) fillListResults();
      return;
    }
  } catch (e) {
    if (e.offline || /Token ไม่ถูกต้อง|unauthorized/i.test(e.message)) {
      rangeLoading = false;
      if (S.view === 'list' && S.q) fillListResults();
      return;
    }
  }
  // backend เวอร์ชันเก่า: ขอทีละเดือน
  let i = 0;
  const worker = async () => {
    while (i < months.length) {
      const m = months[i++];
      await loadList(m, true);
      if (S.view === 'list' && S.q) fillListResults();
    }
  };
  await Promise.all([worker(), worker(), worker()]);   // โหลดทีละ 3 เดือนพร้อมกัน
  rangeLoading = false;
  if (S.view === 'list' && S.q) fillListResults();
}

// ------------------------------------------------------------ wallets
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

// แผนภาพกาลอวกาศยุบตัวตามมวลเงินจริงของแต่ละกระเป๋า (Spacetime Gravity Well SVG · 0 เลเยอร์เพิ่ม · แตะดาวเพื่อเลื่อนไปกระเป๋านั้น)
function gravWellCard(ws, allTotal, savings) {
  const avail = round2(allTotal - savings);
  const posSum = ws.reduce((s, w) => s + Math.max(0, Number(w.balance || 0)), 0) || 1;
  const W = 340, H = 74;
  const n = Math.max(1, ws.length);
  const padX = n === 1 ? W / 2 : 44;
  const step = n > 1 ? (W - padX * 2) / (n - 1) : 0;
  let maxM = 0, heavyIdx = 0;
  const nodes = ws.map((w, i) => {
    const bal = Math.max(0, Number(w.balance || 0));
    const m = bal / posSum;
    if (m > maxM) { maxM = m; heavyIdx = i; }
    const lk = walletLook(w);
    return {
      idx: i, name: w.name, hue: lk.h, m, pct: Math.round(m * 100),
      x: n === 1 ? W / 2 : padX + i * step,
      depth: 5 + 25 * Math.sqrt(m),
      r: 3.6 + 5.2 * Math.sqrt(m)
    };
  });
  const sig = n > 4 ? 22 : 28;
  const dipAt = (x) => {
    let d = 0;
    for (const nd of nodes) {
      const dx = x - nd.x;
      d += nd.depth * Math.exp(-(dx * dx) / (2 * sig * sig));
    }
    return d;
  };
  // วาดตาข่ายกาลอวกาศ 3 ชั้นโค้งยุบลงตามมวลแต่ละกระเป๋า + เส้นแวงแนวดิ่งดึงเข้าหาหลุมมวล
  let curves = '', verts = '', orbs = '';
  for (const [y0, op, sw] of [[12, '.22', '.75'], [20, '.38', '.95'], [28, '.24', '.75']]) {
    let d = '';
    for (let x = 0; x <= W; x += 6) {
      const y = y0 + dipAt(x) * (y0 === 20 ? 1 : y0 === 12 ? 0.72 : 1.12);
      d += (x === 0 ? 'M' : 'L') + `${x} ${y.toFixed(1)}`;
    }
    curves += `<path d="${d}" class="gw-curve" stroke-opacity="${op}" stroke-width="${sw}"/>`;
  }
  for (let gx = 20; gx <= W - 20; gx += 20) {
    // ดึงเส้นแนวดิ่งโค้งเอียงเข้าหาหลุมมวลใกล้เคียง
    let pull = 0;
    for (const nd of nodes) {
      const dx = nd.x - gx;
      pull += dx * nd.m * 0.28 * Math.exp(-(dx * dx) / (2 * 48 * 48));
    }
    const yTop = 6, yMid = 20 + dipAt(gx) * 0.65, yBot = 36 + dipAt(gx) * 1.05;
    verts += `<path d="M${gx} ${yTop}Q${(gx + pull).toFixed(1)} ${yMid.toFixed(1)} ${(gx + pull * 1.4).toFixed(1)} ${yBot.toFixed(1)}" class="gw-vert"/>`;
  }
  nodes.forEach((nd) => {
    const cy = 20 + dipAt(nd.x) - nd.r * 0.35;
    const col = `hsl(${nd.hue} 74% 62%)`;
    const glow = `hsl(${nd.hue} 80% 66%)`;
    // กระเป๋าที่มีมวลมากสุดมีวงแหวนจานมวลสารเอียงรอบดาว
    const ring = (nd.idx === heavyIdx && nd.m > 0.25)
      ? `<ellipse cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(nd.r * 2.15).toFixed(1)}" ry="${(nd.r * 0.56).toFixed(1)}" transform="rotate(-14 ${nd.x.toFixed(1)} ${cy.toFixed(1)})" fill="none" stroke="var(--grav-gold)" stroke-width="1.1" stroke-opacity=".75"/>`
      : '';
    orbs += `<g class="gw-orb" data-wi="${nd.idx}">`
      + `<circle cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(nd.r * 2.1).toFixed(1)}" fill="${glow}" fill-opacity=".16"/>`
      + ring
      + `<circle cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${nd.r.toFixed(1)}" fill="${col}" stroke="rgba(255,248,228,.75)" stroke-width=".9"/>`
      + `<circle cx="${(nd.x - nd.r * 0.28).toFixed(1)}" cy="${(cy - nd.r * 0.28).toFixed(1)}" r="${(nd.r * 0.32).toFixed(1)}" fill="#FFFDF5" fill-opacity=".75"/>`
      + `</g>`;
  });
  const svgWrap = h('div', { class: 'gw-visual' });
  svgWrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="gw-svg" aria-hidden="true">${verts}${curves}${orbs}</svg>`;
  // ป้ายชื่อใต้หลุมมวล แตะเพื่อเลื่อนและวาบกระเป๋านั้น
  const labels = h('div', { class: 'gw-labels', style: `--wn:${n}` }, nodes.map((nd) => h('button', {
    type: 'button', class: 'gw-lbl', style: `--wh:${nd.hue}`,
    onclick: () => {
      const target = document.getElementById('wcard-' + nd.idx);
      if (!target) return;
      buzz(6);
      target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
      springEl(target, [{ transform: 'scale(.975)' }, { transform: 'scale(1.015)', offset: 0.45 }, { transform: 'scale(1)' }], 380);
    }
  }, h('i', { 'aria-hidden': 'true' }), h('span', null, nd.name), h('b', { class: 'num' }, `${nd.pct}%`))));

  const massBar = h('div', { class: 'gw-bar', 'aria-hidden': 'true' },
    nodes.filter((nd) => nd.m > 0).map((nd) => h('span', { style: `flex:${nd.m.toFixed(4)};--wh:${nd.hue}` })));

  return h('section', { class: 'grav-well' },
    h('div', { class: 'gw-top' },
      h('div', null,
        h('span', { class: 'eyebrow' }, 'มวลรวมทั้งหมด'),
        h('div', { class: 'm-big num', 'data-flash': '' }, h('small', null, '฿'), tw('wall-tot', allTotal, 'bal'))),
      h('div', { class: 'gw-split num' },
        h('div', null, 'ใช้ได้ ', h('b', { class: 'bal' }, money(avail))),
        savings > 0 ? h('div', { class: 'gw-sav' }, 'เงินเก็บ ', h('b', { class: 'bal' }, money(savings))) : null)),
    svgWrap,
    labels,
    massBar);
}

function renderWallets() {
  const b = S.boot;
  const ws = wallets();
  const posSum = ws.reduce((s, w) => s + Math.max(0, Number(w.balance || 0)), 0) || 1;
  const allTotal = round2(ws.reduce((s, w) => s + Number(w.balance || 0), 0));
  const savings = round2(ws.filter((w) => w.type === 'Savings').reduce((s, w) => s + Number(w.balance || 0), 0));

  const busy = (btn, fn, keys) => async () => {
    btn.disabled = true; btn.classList.add('loading');
    try { await fn(); (keys || []).forEach((k) => { delete S.drafts[k]; }); await refresh(true); }
    catch (e) { toast(e.message); } finally { btn.disabled = false; btn.classList.remove('loading'); }
  };
  const dIn = (key, attrs, def) => h('input', { ...attrs, value: key in S.drafts ? S.drafts[key] : def,
    oninput: (e) => { S.drafts[key] = e.target.value; } });

  const startInput = dIn('start', { class: 'input', type: 'date', id: 'start-date', 'aria-label': 'วันเริ่มใช้แอพ' }, b.startDate || '');
  const startBtn = h('button', { class: 'btn ghost', type: 'button' }, 'บันทึก');
  startBtn.onclick = busy(startBtn, async () => {
    if (!startInput.value) throw new Error('เลือกวันที่ก่อน');
    await api('setStartDate', { date: startInput.value }); toast('บันทึกวันเริ่มใช้แล้ว');
  }, ['start']);

  const cards = ws.map((w, idx) => {
    const opening = dIn(w.name + ':opening', { class: 'input num', type: 'number', inputmode: 'decimal', step: '0.01', 'aria-label': 'ยอดตั้งต้น ' + w.name }, w.opening);
    const openBtn = h('button', { class: 'btn ghost', type: 'button' }, 'บันทึก');
    openBtn.onclick = busy(openBtn, async () => {
      if (opening.value === '' || !isFinite(Number(opening.value))) throw new Error('ใส่ยอดตั้งต้นเป็นตัวเลข');
      await api('setWalletOpening', { name: w.name, opening: Number(opening.value) }); toast('บันทึกยอดตั้งต้นแล้ว');
    }, [w.name + ':opening']);
    const counted = dIn(w.name + ':counted', { class: 'input num', type: 'number', inputmode: 'decimal', step: '0.01', placeholder: 'ยอดในแอพธนาคารตอนนี้', 'aria-label': 'ยอดจริงตอนนี้ ' + w.name }, w.counted === null ? '' : w.counted);
    const cntBtn = h('button', { class: 'btn ghost', type: 'button' }, 'เทียบ');
    cntBtn.onclick = busy(cntBtn, async () => {
      if (counted.value === '' || !isFinite(Number(counted.value))) throw new Error('ใส่ยอดจริงเป็นตัวเลข');
      const val = Number(counted.value);
      if (Math.abs(val - Number(w.balance || 0)) < 0.005) S.celebrateWallet = w.name;
      await api('setCounted', { name: w.name, counted: val });
    }, [w.name + ':counted']);
    const newName = dIn(w.name + ':name', { class: 'input', type: 'text', maxlength: '30', 'aria-label': 'ชื่อกระเป๋า ' + w.name }, w.name);
    const renBtn = h('button', { class: 'btn ghost', type: 'button' }, 'เปลี่ยนชื่อ');
    renBtn.onclick = busy(renBtn, async () => {
      const to = newName.value.trim();
      if (!to || to === w.name) throw new Error('พิมพ์ชื่อใหม่ก่อน');
      const r = await api('renameWallet', { from: w.name, to });
      const m = LS.get('ttm_catWallet', {}); for (const k in m) if (m[k] === w.name) m[k] = to; LS.set('ttm_catWallet', m);
      for (const L of Object.values(S.lists)) if (L) L.dirty = true;
      S.hist = null; LS.del('ttm_hist');
      S.openWallets.delete(w.name); S.openWallets.add(to);
      toast(`เปลี่ยนชื่อแล้ว อัปเดต ${r.transactionsUpdated} รายการ`);
    }, [w.name + ':name']);
    let diff = null;
    if (w.difference !== null && w.difference !== undefined) {
      diff = Math.abs(w.difference) < 0.005
        ? h('span', { class: 'diff-ok' }, 'ยอดตรง')
        : h('span', { class: 'diff-bad num bal' }, `ต่าง ${w.difference > 0 ? '+' : '−'}${money(Math.abs(w.difference))}`);
    }
    const body = h('div', { class: 'body stack' },
      h('p', { class: 'hint' }, 'ยอดตามระบบ ', h('span', { class: 'bal' }, money(w.balance)), ' = ยอดตั้งต้น + รายการตั้งแต่วันเริ่มใช้'),
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'ยอดตั้งต้น (ณ วันเริ่มใช้)'), opening), openBtn),
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'ยอดจริงตอนนี้ (ไว้เทียบ)'), counted), cntBtn),
      w.difference && Math.abs(w.difference) >= 0.005
        ? h('p', { class: 'hint' }, w.difference < 0 ? 'เงินจริงน้อยกว่าในระบบ อาจมีรายจ่ายที่ลืมจด' : 'เงินจริงมากกว่าในระบบ อาจมีรายรับที่ลืมจด หรือจดรายจ่ายเกิน')
        : null,
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'ชื่อกระเป๋า'), newName), renBtn));
    const lk = walletLook(w);
    const balNum = Number(w.balance || 0);
    const pct = balNum > 0 ? Math.round((balNum / posSum) * 100) : 0;
    const subParts = [];
    if (lk.lbl !== w.name) subParts.push(lk.lbl);
    if (pct > 0) subParts.push(`${pct}% ของมวลรวม`);
    const sum = h('summary', { 'data-flash': '' },
      h('span', { class: 'w-ico' }, svgIcon(lk.ico, 18)),
      h('span', { class: 'name' }, w.name, subParts.length ? h('small', { class: 'num' }, subParts.join(' · ')) : null),
      diff,
      h('span', { class: 'w-bal-col' },
        tw('ww:' + w.name, balNum, 'num bal w-amt' + (balNum < 0 ? ' neg' : '')),
        h('span', { class: 'w-mass', 'aria-hidden': 'true' }, h('i', { class: 'w-mass-fill', style: `--wp:${Math.max(balNum > 0 ? 5 : 0, pct)}%` }))),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 17)));
    const det = h('details', {
      class: 'wallet', id: 'wcard-' + idx, style: `--wh:${lk.h}`, open: S.openWallets.has(w.name),
      ontoggle: (e) => {
        if (e.target.open) {
          S.openWallets.add(w.name);
          if (!reduceMotion()) { body.classList.remove('opening'); requestAnimationFrame(() => body.classList.add('opening')); }
        } else S.openWallets.delete(w.name);
      }
    }, sum, body);
    sum.addEventListener('click', (e) => {
      if (!det.open) { cardFlip(sum); return; }   // กำลังจะกาง: เอียงพลิก + แสงวิ่งผ่านเหมือนพลิกบัตร
      if (reduceMotion() || det.classList.contains('closing')) return;
      e.preventDefault();
      buzz(5);
      det.classList.add('closing');
      const ch = sum.querySelector('.chev');
      if (ch) ch.style.transform = 'rotate(0deg)';
      setTimeout(() => { det.open = false; det.classList.remove('closing'); if (ch) ch.style.transform = ''; }, 175);
    });
    if (S.flipWallet === w.name) { S.flipWallet = null; afterPaint(() => cardFlip(sum)); }   // แตะบัตรจากหน้าแรกมา
    if (S.celebrateWallet === w.name && diff && diff.classList.contains('diff-ok')) {
      S.celebrateWallet = null;
      afterPaint(() => {
        buzz([10, 30, 12]);
        springEl(diff, [{ transform: 'scale(.82)' }, { transform: 'scale(1.14)', offset: 0.45 }, { transform: 'scale(1)' }], 320);
        miniSparkle(diff);
      });
    }
    return det;
  });

  const addName = dIn('add:name', { class: 'input', type: 'text', maxlength: '30', placeholder: 'เช่น SCB', 'aria-label': 'ชื่อกระเป๋าใหม่' }, '');
  const addType = h('select', { class: 'input', 'aria-label': 'ประเภทกระเป๋าใหม่' }, ['Bank', 'E-wallet', 'Cash', 'Savings', 'Other'].map((t) => h('option', { value: t }, t)));
  const addBtn = h('button', { class: 'btn', type: 'button' }, 'เพิ่มกระเป๋า');
  addBtn.onclick = busy(addBtn, async () => {
    if (!addName.value.trim()) throw new Error('ใส่ชื่อกระเป๋าก่อน');
    await api('addWallet', { name: addName.value.trim(), type: addType.value, opening: 0 }); toast('เพิ่มกระเป๋าแล้ว');
  }, ['add:name']);

  const startLbl = b.startDate ? dayLabel(b.startDate) : '';
  const startDisp = !b.startDate ? 'ยังไม่ตั้ง' : (startLbl === 'วันนี้' || startLbl === 'เมื่อวาน' ? startLbl : `${startLbl} ${b.startDate.slice(0, 4)}`);
  const startDrawer = h('details', { class: 'grav-drawer', open: ('start' in S.drafts) || !b.startDate },
    h('summary', null,
      h('span', { class: 'gd-t' }, 'วันเริ่มใช้แอพ'),
      h('span', { class: 'gd-v num' }, startDisp),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 15))),
    h('div', { class: 'gd-body stack' },
      h('p', { class: 'hint' }, 'ยอดคงเหลือนับเฉพาะรายการตั้งแต่วันนี้ ใส่ยอดตั้งต้นของทุกกระเป๋าเป็นยอดจริงตอนเช้าของวันนั้น'),
      h('div', { class: 'row' }, h('div', { class: 'field' }, startInput), startBtn)));

  const addDrawer = h('details', { class: 'grav-drawer', open: 'add:name' in S.drafts },
    h('summary', null,
      h('span', { class: 'gd-t' }, 'เพิ่มกระเป๋าใหม่'),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 15))),
    h('div', { class: 'gd-body stack' }, addName, addType, addBtn));

  const warpSw = h('button', {
    type: 'button', class: 'g-sw', role: 'switch',
    'aria-checked': String(!!S.bhWarp), 'aria-label': 'เปิด-ปิดเลนส์บิดพื้นหลังรอบหลุมดำ',
    onclick: () => {
      buzz(6);
      S.bhWarp = !S.bhWarp;
      LS.set('ttm_bh_warp', S.bhWarp);
      syncBhWarp();
      warpSw.setAttribute('aria-checked', String(S.bhWarp));
      if (S.viewKey) S.viewKey.wallets = S.lastKey = viewSig('wallets');
      toast(S.bhWarp ? 'เปิดเลนส์บิดพื้นหลังแล้ว · ลองเลื่อนจอดูเลย' : 'ปิดเลนส์บิดพื้นหลังแล้ว (โหมดลื่นปกติ)');
    }
  });
  const warpCard = h('div', { class: 'grav-toggle' },
    h('div', { class: 'gt-info' },
      h('div', { class: 'gt-head' }, 'บิดพื้นหลังรอบหลุมดำ', h('span', { class: 'gt-tag' }, 'ทดลอง')),
      h('div', { class: 'gt-sub' }, 'ดึงภาพและตัวเลขข้างหลังให้โค้งตามแรงโน้มถ่วงจริง (อาจหน่วงตอนปัดเร็ว)')),
    warpSw);

  const els = [
    h('header', { class: 'v-head' },
      h('div', { class: 'eyebrow' }, `สนามแรงโน้มถ่วง · ${ws.length} กระเป๋า`),
      h('h1', { class: 'v-title' }, 'กระเป๋า')),
    gravWellCard(ws, allTotal, savings),
    h('section', { class: 'grav-list' }, cards),
    h('section', { class: 'grav-tools' }, startDrawer, addDrawer, warpCard),
    h('section', { class: 'grav-foot' },
      S.installEvt ? h('button', { class: 'btn', type: 'button', onclick: async () => { const ev = S.installEvt; S.installEvt = null; try { await ev.prompt(); } catch (e) { /* ignore */ } render(); } }, 'ติดตั้งเป็นแอพบนหน้าจอ') : null,
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { S.view = 'setup'; render(); } }, 'ตั้งค่าการเชื่อมต่อ'),
      h('p', { class: 'hint' }, `TT Money ${APP_VERSION}`))
  ];
  $('#v-wallets').replaceChildren(...els);
}

// กางกระเป๋า: การ์ดเอียงพลิกนิด ๆ แล้วแสงวิ่งผ่าน (เล่นเฉพาะตอนผู้ใช้กาง ไม่ผูกกับ event toggle ที่ยิงซ้ำตอนวาดหน้าใหม่)
function cardFlip(sum) {
  if (reduceMotion() || !sum.animate) return;
  sum.animate([
    { transform: 'perspective(700px) rotateX(0deg)' },
    { transform: 'perspective(700px) rotateX(14deg) scale(.985)', offset: 0.3 },
    { transform: 'perspective(700px) rotateX(-3deg)', offset: 0.7 },
    { transform: 'perspective(700px) rotateX(0deg)' }
  ], { duration: 520, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  const sheen = h('span', { class: 'w-sheen', 'aria-hidden': 'true' });
  sum.append(sheen);
  const a = sheen.animate([{ transform: 'translate3d(-120%, 0, 0) skewX(-18deg)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'translate3d(260%, 0, 0) skewX(-18deg)', opacity: 0 }],
    { duration: 640, delay: 60, easing: 'cubic-bezier(.3, 0, .2, 1)' });
  a.onfinish = a.oncancel = () => sheen.remove();
}

// ------------------------------------------------------------ entry sheet (จด / แก้ไข)
// กระเป๋าเริ่มต้น = เงินสด; ถ้าหมวดนั้นเคยจ่ายด้วยกระเป๋าไหน จะเลือกกระเป๋านั้นให้ (เช่น Subscriptions = TrueMoney)
function defaultWallet() {
  const names = walletNames();
  return names.includes('เงินสด') ? 'เงินสด' : (names[0] || '');
}
function walletForCategory(cat, fallback) {
  const map = LS.get('ttm_catWallet', {});
  return map[cat] && walletNames().includes(map[cat]) ? map[cat] : fallback;
}

let sheetTimer = null, sheetOpenTimer = null, coverTimer = null, voidSparkTimer = null, ignorePopTimer = null;
const HAS_CW = typeof window.CloseWatcher === 'function';
function setBgInert(on) {
  for (const sel of ['#main', '.top', '.dock']) {
    const el = $(sel);
    if (el) el.inert = !!on;
  }
}
function disarmSheetClose(fromPop) {
  if (S.closeWatcher) {
    const w = S.closeWatcher;
    S.closeWatcher = null;
    try { w.destroy(); } catch (e) { /* ignore */ }
  }
  if (!fromPop && history.state && history.state.ttmSheet) {
    S.ignorePop = true;
    S.popPending = true;
    clearTimeout(ignorePopTimer);
    ignorePopTimer = setTimeout(() => { S.ignorePop = false; S.popPending = false; }, 500);   // กันพลาดกรณี popstate ไม่ยิงจะได้ไม่ค้าง
    history.back();
  }
}
function armSheetClose() {
  // Chrome 126+ / Android PWA: ใช้ CloseWatcher แทนการปลอม history.pushState
  // เพื่อไม่ให้ Chrome เล่นแอนิเมชันปัดย้อนแท็บทับตอนกด/ปัดย้อนกลับมือถือ → หดกลับเข้าหลุมดำตรง ๆ เลย!
  if (HAS_CW) {
    if (S.closeWatcher) return;
    try {
      const w = new CloseWatcher();
      w.addEventListener('close', () => {
        if (S.closeWatcher === w) S.closeWatcher = null;
        if (sheetOpen()) closeSheet({ burst: true, fromPop: true });
      });
      S.closeWatcher = w;
      return;
    } catch (e) { /* fallback ไปใช้ history ด้านล่าง */ }
  }
  if (!S.popPending && history.state && history.state.ttmSheet) return;
  if (S.popPending) return;   // รอ popstate จาก history.back() เสร็จก่อน แล้ว popstate จะ push กลับให้ถ้าแผ่นยังเปิดอยู่
  try { history.pushState({ ttmSheet: 1 }, ''); } catch (e) { /* ignore */ }
}
function clearVoid() {
  clearTimeout(voidSparkTimer);
  const v = $('#bh-void');
  if (v) { v.getAnimations().forEach((a) => a.cancel()); v.hidden = true; }
}
function voidFullScale(cx, cy) {
  const W = document.documentElement.clientWidth, H = window.innerHeight;
  const maxR = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
  return (maxR / 49.9) * 1.06;   // แกนดำ 78% ของรัศมี 64px (=49.9px) ขยายคลุมมุมไกลสุดของจอได้สนิท
}
// การ์ดจอเบา ๆ ตอนแผ่นจดเปิด (มือถือรุ่นประหยัด + จอ 120Hz):
//  - ระหว่างแอนิเมชัน (sheet-anim) ซ่อนดาวที่ขยับ/ของประจำหน้า
//  - เปิดเสร็จแล้ว (sheet-covered) ซ่อนท้องฟ้ากับหน้าข้างหลังทั้งหมด (แผ่นจดบังอยู่แล้ว) กดตัวเลขการ์ดจอวาดแค่แผ่นจด
//  - ปิด: คืนหน้าข้างหลังก่อน รอ 2 เฟรมให้วาดเสร็จ แล้วค่อยถอยแผ่นจด/หดหลุมดำ (ไม่งั้นตอนปิดจะสะดุด/วาร์ป)
function setCover(open, delay) {
  clearTimeout(coverTimer);
  const b = document.body.classList;
  if (!open) { b.remove('sheet-anim', 'sheet-covered'); return; }
  b.add('sheet-anim');
  coverTimer = setTimeout(() => { b.remove('sheet-anim'); if (sheetOpen()) b.add('sheet-covered'); }, 420 + (delay || 0));
}
const sheetOpen = () => !$('#sheet').hidden && !$('#sheet').classList.contains('closing');
function showSheet(opts) {
  opts = opts || {};
  const s = $('#sheet');
  const wasClosed = s.hidden || s.classList.contains('closing');
  if (wasClosed && document.activeElement && !s.contains(document.activeElement)) S.sheetPrevFocus = document.activeElement;
  clearTimeout(sheetTimer); clearTimeout(sheetOpenTimer); clearVoid();
  S.closeWait = false;
  s.style.transform = '';
  $('#main').style.transform = ''; $('#main').style.opacity = '';
  s.classList.remove('closing', 'dragging', 'snap-back', 'uncover', 'grow');
  s.style.transformOrigin = ''; s.style.opacity = '';
  s.getAnimations().forEach((a) => a.cancel());
  s.setAttribute('aria-label', S.sheetMode === 'presets' ? 'จัดการปุ่มจดเร็ว' : (S.form && S.form.editId ? 'แก้ไขรายการ' : 'จดรายการ'));
  s.hidden = false;
  setBgInert(true);
  seasonApply(s);   // ธีมเทศกาล/ฤดู (days.js): สีเน้น + ของประดับนิ่ง
  document.body.style.overflow = 'hidden';
  document.body.classList.add('sheet-open');
  if (!$('#toast').hidden) hideToast();   // แจ้งเตือนเก่าจะไปบังช่องตัวเลข
  armSheetClose();
  // เปิดจากปุ่มหลุมดำ (Singularity Dive): วงหลุมดำ 128px ขยายกลืนจอด้วย GPU scale() แล้วหน้าจดค่อย ๆ เผยขึ้นมากลางความมืด (ไม่มี clip-path/mask)
  if (opts.grow && !reduceMotion() && s.animate) {
    const g = opts.grow, v = $('#bh-void');
    S.growFrom = g;
    s.classList.add('grow');   // ปิด slide-up CSS เดิม ให้ WAAPI คุมจังหวะเผยตัวแทน
    const voidDelay = g.voidDelay != null ? g.voidDelay : (g.delay || 0);
    const voidDur = 330, sheetDelay = voidDelay + Math.round(voidDur * 0.56), sheetDur = 260;
    setCover(true, Math.max(0, sheetDelay + sheetDur - 380));
    if (v && v.animate) {
      const fullScale = voidFullScale(g.cx, g.cy);
      v.style.left = g.cx.toFixed(1) + 'px';
      v.style.top = g.cy.toFixed(1) + 'px';
      v.hidden = false;
      v.animate([
        { transform: 'scale(.18)', opacity: 0 },
        { transform: 'scale(.34)', opacity: 1, offset: 0.14 },
        { transform: `scale(${fullScale.toFixed(2)})`, opacity: 1 }
      ], { duration: voidDur, delay: voidDelay, easing: 'cubic-bezier(.42, 0, .2, 1)', fill: 'forwards' });
    }
    s.style.transformOrigin = '50% 50%';
    const shA = s.animate([
      { transform: 'scale(.92)', opacity: 0 },
      { transform: 'none', opacity: 1 }
    ], { duration: sheetDur, delay: sheetDelay, fill: 'backwards', easing: 'cubic-bezier(.16, .84, .3, 1)' });
    shA.onfinish = () => { if (sheetOpen()) clearVoid(); };
    voidSparkTimer = setTimeout(() => starBurst(g.cx, g.cy, 'out'), voidDelay + 55);
    return;
  }
  setCover(true, 0);
  if (!reduceMotion() && !opts.plain) {
    s.classList.add('opening');
    sheetOpenTimer = setTimeout(() => s.classList.remove('opening'), 480);
  }
}
// ปิดแผ่นจด  opts.fromPop: ถูกเรียกจากปุ่มย้อนกลับของมือถือ (CloseWatcher หรือ popstate)
function closeSheet(opts) {
  opts = opts || {};
  const s = $('#sheet');
  if (s.hidden || s.classList.contains('closing') || S.closeWait || S.fxBusy) return;
  disarmSheetClose(opts.fromPop);
  clearTimeout(sheetOpenTimer);
  seasonClear();
  const covered = document.body.classList.contains('sheet-covered');
  setCover(false);
  const restoreFocus = () => {
    setBgInert(false);
    const prev = S.sheetPrevFocus;
    S.sheetPrevFocus = null;
    if (prev && prev.isConnected && typeof prev.focus === 'function') {
      try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  };
  const go2 = () => {
    S.closeWait = false;
    s.classList.remove('uncover');
    document.body.style.overflow = '';
    document.body.classList.remove('sheet-open');
    $('#main').style.transform = ''; $('#main').style.opacity = '';
    s.style.transform = '';
    s.classList.remove('dragging', 'snap-back', 'opening');
    clearVoid();
    if (reduceMotion()) { s.hidden = true; s.classList.remove('grow'); if (S.swallow) spitTabs(); restoreFocus(); return; }
    clearTimeout(sheetTimer);
    const shrink = opts.burst && s.classList.contains('grow') && s.animate;
    if (!shrink) s.classList.remove('grow');   // ปิดแบบอื่น (บันทึก/ลากลง) = เลื่อนลงตามปกติ
    s.classList.add('closing');
    let dur = 230;
    if (shrink) {   // ปิดด้วย X/ย้อนกลับ: หน้าจดจางลงความมืด แล้ววงหลุมดำหดดูดกลับลงแกนปุ่ม
      const g = S.growFrom, v = $('#bh-void');
      const fadeDur = 160;
      dur = 420;
      s.getAnimations().forEach((a) => a.cancel());
      s.style.transformOrigin = '50% 50%';
      const shOut = s.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'scale(.92)', opacity: 0 }
      ], { duration: fadeDur, easing: 'cubic-bezier(.4, 0, .8, .5)', fill: 'forwards' });
      shOut.onfinish = () => { s.hidden = true; shOut.cancel(); };
      if (g && v && v.animate) {
        const fullScale = voidFullScale(g.cx, g.cy);
        v.style.left = g.cx.toFixed(1) + 'px';
        v.style.top = g.cy.toFixed(1) + 'px';
        v.hidden = false;
        v.animate([
          { transform: `scale(${fullScale.toFixed(2)})`, opacity: 1 },
          { transform: `scale(${fullScale.toFixed(2)})`, opacity: 1, offset: 0.24 },
          { transform: 'scale(.22)', opacity: 1, offset: 0.90 },
          { transform: 'scale(.14)', opacity: 0 }
        ], { duration: dur, easing: 'cubic-bezier(.45, 0, .22, 1)', fill: 'forwards' });
        voidSparkTimer = setTimeout(() => starBurst(g.cx, g.cy, 'in'), 70);
      }
    }
    sheetTimer = setTimeout(() => {
      clearVoid();
      s.hidden = true; s.classList.remove('closing', 'grow');
      s.getAnimations().forEach((a) => a.cancel()); s.style.transformOrigin = '';
      if (S.swallow) spitTabs();   // หลุมดำพ่นบาร์เมนูกลับออกมา
      else if (opts.burst) fabPop();   // ปิดด้วย X/ย้อนกลับ: ปุ่ม + เด้งรับ
      restoreFocus();
    }, dur);
  };
  if (!covered || reduceMotion()) { go2(); return; }
  // หน้าข้างหลังเพิ่งกลับมา: แผ่นจดโปร่งนิดเดียว (เบราว์เซอร์จะยอมวาดสิ่งที่อยู่ข้างหลัง) รอ 2 เฟรม แล้วค่อยเริ่มหดหลุมดำ/เลื่อนลง
  S.closeWait = true;
  s.classList.add('uncover');
  requestAnimationFrame(() => requestAnimationFrame(() => { if (S.closeWait) go2(); }));
}

function openEntry(tx, opts) {
  if (!S.boot) return;
  if (tx && (tx.pending || tx.queued || String(tx.id || '').startsWith('tmp-'))) { toast('รายการนี้กำลังซิงค์ แก้ได้ในอีกแป๊บนึงนะ'); return; }
  if (tx) {
    S.form = {
      editId: tx.id, orig: tx, legacy: tx.source === 'legacy', type: tx.type, amount: String(tx.amount), category: tx.category,
      subCategory: tx.subCategory || '', wallet: tx.wallet || '', toWallet: tx.toWallet || '', note: tx.note || '',
      dateTime: tx.dateTime ? normDT(tx.dateTime).replace(' ', 'T') : nowLocal(), split: tx.type === 'Expense' && tx.myShare != null && tx.myShare !== '' && Number(tx.myShare) !== Number(tx.amount),
      myShare: String(tx.myShare ?? tx.amount), topup: false, topupFrom: '', topupAmount: '', rentForMonth: tx.rentForMonth || '',
      customCat: false, timeNow: false, whenOpen: false
    };
  } else {
    S.form = {
      editId: null, legacy: false, type: 'Expense', amount: '', category: '', subCategory: '', wallet: defaultWallet(),
      toWallet: '', note: '', dateTime: nowLocal(), split: false, myShare: '', topup: false, topupFrom: '', topupAmount: '',
      rentForMonth: curMonth(), customCat: false, timeNow: true, whenOpen: false
    };
  }
  if (opts && opts.preset) { applyPreset(S.form, opts.preset); S.form.catBy = S.form.noteBy = 'preset'; }   // กดปุ่มจดเร็วจากหน้าภาพรวม: กรอกให้ แก้ได้ก่อนบันทึก
  else if (!tx) autoGuess(S.form);   // จดใหม่: แอพเดาจากเวลา/วัน/นิสัยที่ผ่านมา แล้วกรอกให้เลย
  S.segPrev = null;
  S.sheetMode = 'entry';
  showSheet(opts);
  renderSheet();
  // ของประจำเทศกาลร่วงครั้งเดียว หลังแผ่นจดเปิดเสร็จ (ไม่แย่งจังหวะกับ animation เปิด)
  const g = opts && opts.grow;
  seasonFall(reduceMotion() ? 0 : g ? (g.voidDelay != null ? g.voidDelay : (g.delay || 0)) + 460 : 300);
}

function categoriesFor(type) {
  const list = (S.boot.categories || []).filter((c) => c.type === type).map((c) => c.category);
  if (type === 'Transfer' && !list.includes('โอนย้าย')) list.unshift('โอนย้าย');
  return [...new Set(list)];
}

function validate(f) {
  const amt = Number(f.amount);
  const names = walletNames();
  if (!(amt > 0) || !isFinite(amt)) return 'ใส่จำนวนเงินก่อน';
  if (amt >= 1e10) return 'จำนวนเงินมากเกินไป';
  if (f.type !== 'Transfer' && !f.category.trim()) return 'เลือกหมวดก่อน';
  if (!(f.legacy && !f.wallet) && !names.includes(f.wallet)) return 'เลือกกระเป๋าก่อน';
  if (f.type === 'Transfer') {
    if (!(f.legacy && !f.toWallet) && !names.includes(f.toWallet)) return 'เลือกกระเป๋าปลายทาง';
    if (f.toWallet && f.toWallet === f.wallet) return 'กระเป๋าต้นทางกับปลายทางต้องต่างกัน';
  }
  if (f.type === 'Expense' && f.split) {
    const m = Number(f.myShare);
    if (f.myShare === '' || !(m >= 0) || !isFinite(m) || m > amt) return 'ส่วนของฉันต้องอยู่ระหว่าง 0 ถึงจำนวนเงิน';
  }
  if (f.type === 'Expense' && f.topup && !f.editId) {
    const ta = Number(f.topupAmount);
    if (!names.includes(f.topupFrom)) return 'เลือกกระเป๋าที่ถูกดึงเงินมาเติม';
    if (f.topupFrom === f.wallet) return 'กระเป๋าที่เติมต้องไม่ใช่กระเป๋าเดียวกับที่จ่าย';
    if (!(ta > 0) || !isFinite(ta)) return 'ใส่ยอดที่ถูกเติม';
    if (ta >= 1e10) return 'ยอดที่ถูกเติมมากเกินไป';
  }
  if (!f.dateTime) return 'ใส่วันเวลา';
  return null;
}

function baseItem(f) {
  const amt = Number(f.amount);
  const it = {
    type: f.type, category: f.type === 'Transfer' ? (f.category || 'โอนย้าย') : f.category.trim(),
    subCategory: f.subCategory.trim(), amount: amt, wallet: f.wallet, note: f.note.trim(), dateTime: f.dateTime
  };
  it.toWallet = f.type === 'Transfer' ? f.toWallet : '';
  it.myShare = f.type === 'Expense' && f.split ? Number(f.myShare) : amt;
  it.rentForMonth = f.category === RENT_CATEGORY ? (f.rentForMonth || '') : '';
  return it;
}

// ข้อความ → ส่วนที่ต้องแก้ (สั่นให้เห็นว่าต้องไปแก้ตรงไหน)
const ERR_TARGET = { 'เลือกหมวดก่อน': '.cat-flow', 'เลือกกระเป๋าก่อน': '[data-wgroup="main"]', 'เลือกกระเป๋าปลายทาง': '[data-wgroup="to"]' };
function showEntryError(msg) {
  const el = $('#entry-err');
  if (!el) return;
  el.textContent = msg; el.hidden = false;
  const rm = reduceMotion() || !el.animate;
  if (!rm) el.animate([{ opacity: 0, transform: 'translate3d(-8px, 0, 0) scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3, 1.35, .6, 1)' });
  const sel = ERR_TARGET[msg];
  const sec = sel && $('#sheet ' + sel) && $('#sheet ' + sel).closest('.sec');
  const sc = $('.sheet-scroll');
  if (sec) {
    sec.classList.add('need');
    setTimeout(() => sec.classList.remove('need'), 1600);
    if (sc) {
      const sr = sec.getBoundingClientRect(), cr = sc.getBoundingClientRect();
      if (sr.top < cr.top || sr.bottom > cr.bottom) sec.scrollIntoView({ block: 'nearest', behavior: rm ? 'auto' : 'smooth' });
    }
  } else if (sc) {
    const er = el.getBoundingClientRect(), cr = sc.getBoundingClientRect();
    if (er.top < cr.top || er.bottom > cr.bottom) el.scrollIntoView({ block: 'nearest', behavior: rm ? 'auto' : 'smooth' });
  }
  const d = sec || $('#amount-display');
  if (d && !rm) {
    d.animate([
      { transform: 'translate3d(0, 0, 0)' },
      { transform: 'translate3d(-7px, 0, 0)', offset: 0.2 },
      { transform: 'translate3d(7px, 0, 0)', offset: 0.4 },
      { transform: 'translate3d(-5px, 0, 0)', offset: 0.65 },
      { transform: 'translate3d(4px, 0, 0)', offset: 0.85 },
      { transform: 'translate3d(0, 0, 0)' }
    ], { duration: 340, easing: 'ease-out' });
  }
  buzz([10, 40, 10]);
}
function reopenWithError(saved, msg) {
  S.sheetMode = 'entry';
  S.form = saved; showSheet(); renderSheet();
  showEntryError(msg);
}

// ------------------------------------------------------------ animation ตอนกดบันทึก (แยกตามชนิด)
// รายจ่าย: ตัวเลขสลายเป็นผงแล้วลอยเข้าแถบ "รายจ่าย"   รายรับ: ฿ กลืนตัวเลขทีละตัวแล้วลอยเข้ากระเป๋าที่เลือก
// โอนย้าย: ตัวเลขหมุนเรียงเป็นวงแล้วถูกดูดเข้าแถบ "โอนย้าย"
// ตัวเลขจริงอยู่ในกล่องที่ตัดขอบ จึงก๊อปแต่ละตัวไปไว้ในชั้นลอย (.fx-layer) ที่ตำแหน่งเดิมก่อนค่อยขยับ (transform/opacity ล้วน)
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
    amtEl.replaceChildren(...[...amtEl.textContent].map((ch) => h('span', null, ch)));   // แยกเป็นตัว ๆ เพื่อวัดตำแหน่ง
    // ก๊อปฟอนต์ทีละค่า (ค่าย่อ font ของตัวเลข tabular จะคืนค่าว่าง ทำให้ตัวก๊อปเล็กผิดขนาด)
    const fontOf = (el) => { const c = getComputedStyle(el); return `font-family:${c.fontFamily};font-size:${c.fontSize};font-weight:${c.fontWeight};letter-spacing:${c.letterSpacing};opacity:${c.opacity}`; };
    // อ่านตำแหน่ง/ฟอนต์/เป้าหมายทั้งหมดก่อนรอบเดียว แล้วค่อยสร้าง element (อ่านสลับเขียน = เบราว์เซอร์ต้องคำนวณ layout ใหม่ทุกตัว)
    const RECT = new Map([cur, ...amtEl.children].map((el) => [el, el.getBoundingClientRect()]));
    const FONT = new Map([[cur, fontOf(cur)], [amtEl, fontOf(amtEl)]]);
    const SEGC = [...sheet.querySelectorAll('.seg button')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const AMTC = (() => { const r = amtEl.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })();
    const clone = (el, font, parent, ox, oy) => {
      const r = RECT.get(el) || el.getBoundingClientRect();
      const c = h('span', { class: 'fx-ch num', style: `left:${r.left - (ox || 0)}px;top:${r.top - (oy || 0)}px;width:${r.width}px;height:${r.height}px;${font};color:${color}` }, el.textContent);
      (parent || layer).append(c);
      return { el: c, r, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const pop = (el, delay) => el && el.animate([{ transform: 'scale(1)' }, { transform: 'scale(.9)', offset: 0.3 }, { transform: 'scale(1.08)', offset: 0.65 }, { transform: 'scale(1)' }],
      { duration: 320, delay, easing: 'ease-out' });
    const segBtn = (i) => sheet.querySelectorAll('.seg button')[i];
    const FX = 460;          // สีกลืนแถบ + ตัวเลขไปถึงแถบ จบพร้อมกันที่เวลานี้ แล้วปิดแผ่นจดต่อทันที
    let total;

    // สีของชนิดที่เลือกกลืนทั้งแถบด้านบน (เปิดช่องแคปซูลให้กว้างขึ้น ปลายมนไม่เบี้ยว)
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
      // ฿ ลอยขึ้นไปทับแถบ "รายรับ" ก่อน แล้วดูดตัวเลขเข้าไปทีละตัว (฿ งับรับทุกตัว)
      const baht = clone(cur, FONT.get(cur));
      const digits = [...amtEl.children].map((sp) => clone(sp, FONT.get(amtEl)));
      disp.style.visibility = 'hidden';
      const T = SEGC[1];
      const wrap = h('span', { class: 'fx-wrap', style: 'left:0;top:0' });
      layer.append(wrap); wrap.append(baht.el);
      const FLY = 200;
      // กล่องห่อมีจุดหมุนที่มุมจอ จึงเลื่อนอย่างเดียว ส่วนการย่อทำที่ตัว ฿ ด้วย property scale (หมุนรอบจุดกลางตัวเอง ไม่ชนกับการงับ)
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
      ], { duration: SUCK, delay: FLY - 40 + i * step, easing: 'cubic-bezier(.55, 0, .85, .35)', fill: 'forwards' }));   // เร่งปลาย = ถูกดูด
      const END = Math.max(FX, arrive[arrive.length - 1] + 40);
      const bites = [{ offset: 0, transform: 'scale(1)' }, { offset: Math.min(0.9, (FLY - 40) / END), transform: 'scale(1)' }];
      arrive.forEach((t) => {
        bites.push({ offset: Math.min(0.96, (t - 30) / END), transform: 'scale(1.32) rotate(-8deg)' });
        bites.push({ offset: Math.min(0.98, (t + 40) / END), transform: 'scale(1.02)' });
      });
      bites.push({ offset: 1, transform: 'scale(0)' });
      bites.sort((a, b) => a.offset - b.offset).forEach((k, i, arr) => { if (i && k.offset <= arr[i - 1].offset) k.offset = Math.min(1, arr[i - 1].offset + 0.001); });
      baht.el.animate(bites, { duration: END, fill: 'forwards' });
      pop(segBtn(1), END - 200);
      total = END;
    } else if (type === 'Transfer') {
      const C = AMTC;
      const wrap = h('span', { class: 'fx-wrap', style: `left:${C.x}px;top:${C.y}px` });
      layer.append(wrap);
      const chars = [cur, ...amtEl.children].map((el) => clone(el, FONT.get(el === cur ? cur : amtEl), wrap, C.x, C.y));
      disp.style.visibility = 'hidden';
      const n = chars.length, R = Math.max(54, n * 11);   // วงกว้างพอให้ตัวเลขขนาดจริงเรียงรอบไม่ชนกัน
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
        { transform: 'rotate(260deg) scale(1)', opacity: 1, offset: 0.52, easing: 'cubic-bezier(.6, 0, .9, .4)' },   // ช่วงหลังเร่ง = ถูกดูด
        { transform: `translate3d(${(T.x - C.x).toFixed(1)}px, ${(T.y - C.y).toFixed(1)}px, 0) rotate(760deg) scale(.04)`, opacity: 0.5 }
      ], { duration: FX, fill: 'forwards' });
      pop(segBtn(2), FX - 200);
      total = FX;
    } else {
      const T = SEGC[0];
      const chars = [cur, ...amtEl.children].map((el) => clone(el, FONT.get(el === cur ? cur : amtEl)));
      disp.style.visibility = 'hidden';
      // ผงของแต่ละตัวเลขสร้างในเฟรมที่ตัวนั้นเริ่มสลาย (ห่างกันตัวละ 35ms) ภาระจะกระจายหลายเฟรม ไม่กองที่เฟรมแรก
      const STAG = Math.min(25, 120 / Math.max(1, chars.length - 1)), MAXD = 30, MAXDUR = FX - 46 - (chars.length - 1) * Math.min(25, 120 / Math.max(1, chars.length - 1));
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
            const mx = dx * 0.35 + (Math.random() - 0.5) * 70, my = dy * 0.35 - 24 - Math.random() * 46;   // โค้งขึ้นเหมือนผงลอย
            dot.animate([
              { transform: 'translate3d(0, 0, 0) scale(.6)', opacity: 0 },
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1, offset: 0.08 },
              { transform: `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0) scale(1.1)`, opacity: 0.95, offset: 0.48 },
              { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.3)`, opacity: 0.25 }
            ], { duration: MAXDUR * (0.82 + Math.random() * 0.18), delay: Math.random() * MAXD, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'forwards' });
          }
          layer.append(frag);
        };
        setTimeout(spawn, 16 + i * STAG);   // เริ่มเฟรมถัดไป: ให้สีกลืนแถบเริ่มก่อน ไม่ไปกองในเฟรมที่กด
      });
      pop(segBtn(0), FX - 200);
      total = FX;
    }
    buzz(8);
    // ไม่คืนช่องตัวเลขให้เห็น (แผ่นจดกำลังจะปิด) ช่องนี้ถูกสร้างใหม่ทุกครั้งที่เปิด/วาดแผ่นจด
    const done = () => { if (!S.fxBusy) return; S.fxBusy = false; layer.remove(); sheet.classList.remove('saving'); resolve(); };
    setTimeout(done, Math.min(total, 1300));
  });
}

async function submitEntry(opts) {
  const f = S.form;
  if (!f || !sheetOpen() || S.fxBusy) return;
  const keepOpen = !!(opts && opts.keepOpen && !f.editId);
  const fromGuess = !f.amount && f.amountGuess > 0 && !f.editId;
  if (fromGuess) f.amount = String(f.amountGuess);   // ไม่ได้พิมพ์ยอด = ใช้ยอดที่เดาไว้
  const problem = validate(f);
  if (problem) { if (fromGuess) f.amount = ''; showEntryError(problem); return; }
  // ยอดต่างจากปกติของหมวดนี้มาก (น่าจะพิมพ์ศูนย์เกิน/ขาด): ถามก่อนครั้งหนึ่ง กดบันทึกซ้ำ = ยืนยัน
  const amtSig = f.type + '|' + f.category + '|' + f.amount;
  if (f.type !== 'Transfer' && f.amtOk !== amtSig && !(f.editId && Number(f.amount) === Number(f.orig.amount))) {
    const chk = gsAmountCheck(guessModel(), f.type, f.category, Number(f.amount));
    if (chk) {
      f.amtOk = amtSig;
      showEntryError(`ปกติ${f.category} ~฿${money(chk.typical)} ${chk.zeros ? (chk.high ? 'ศูนย์เกินหรือเปล่า?' : 'ศูนย์ขาดหรือเปล่า?') : 'ยอดนี้ต่างจากปกติมาก'} ถูกแล้วกดบันทึกอีกครั้ง`);
      return;
    }
  }
  if (f.wallet && f.type !== 'Transfer' && f.category) { const m = LS.get('ttm_catWallet', {}); m[f.category.trim()] = f.wallet; LS.set('ttm_catWallet', m); }
  if (f.timeNow) f.dateTime = nowLocal();   // 'ตอนนี้' = เวลาตอนกดบันทึก
  const saved = { ...f };
  buzz(12);
  if (!keepOpen) await saveFx(f.type);              // เล่น animation ตามชนิดก่อนปิดแผ่นจด

  if (f.editId) {
    // แก้ไข: โชว์ผลทันที ถ้า server ไม่รับค่อยย้อนกลับ
    const op = { kind: 'update', before: f.orig, after: { ...f.orig, ...baseItem(f), dateTime: normDT(f.dateTime), pending: true }, confirmed: 0 };
    closeSheet();
    S.ops.push(op); afterPaint(() => render());
    S.sending++; updateSync();
    try {
      await api('updateTransaction', { id: f.editId, fields: baseItem(f) });
      confirmOp(op);
      toast('แก้ไขแล้ว');
    } catch (e) {
      dropOp(op); render();
      reopenWithError(saved, 'แก้ไขไม่สำเร็จ: ' + e.message);
    } finally { S.sending--; updateSync(); }
    refresh(true);
    return;
  }

  const items = [];
  if (f.type === 'Expense' && f.topup) {
    items.push({ type: 'Transfer', category: 'โอนย้าย', subCategory: 'เติมอัตโนมัติ', amount: Number(f.topupAmount),
      wallet: f.topupFrom, toWallet: f.wallet, note: 'เติมเงินเพื่อจ่าย ' + (f.note.trim() || f.category), dateTime: f.dateTime });
  }
  items.push(baseItem(f));
  const batch = { clientId: uid(), items };
  if (keepOpen) {
    S.form = {
      editId: null, legacy: false, type: saved.type, amount: '', category: '', subCategory: '',
      wallet: saved.wallet, toWallet: saved.type === 'Transfer' ? saved.toWallet : '',
      note: '', dateTime: saved.timeNow ? nowLocal() : saved.dateTime,
      split: false, myShare: '', topup: false, topupFrom: '', topupAmount: '',
      rentForMonth: saved.rentForMonth || curMonth(), customCat: false,
      timeNow: !!saved.timeNow, whenOpen: false,
      catBy: null, noteBy: null, amountGuess: 0, amtOk: ''
    };
    renderSheet();
  } else {
    closeSheet();                 // ปิดทันที จะได้จดรายการต่อไปเร็ว ๆ
  }
  const op = addOpFromBatch(batch, false);
  afterPaint(() => render(keepOpen ? { bg: true } : undefined));   // ยอดเงิน/สรุป/รายการ อัปเดตทันทีไม่ต้องรอ server
  toast(`จดแล้ว ${saved.type === 'Income' ? '+' : saved.type === 'Expense' ? '−' : ''}${money(saved.amount)} ${saved.note.trim() || saved.category || ''}`);
  S.sending++; updateSync();
  try {
    const r = await api('addTransactions', batch);
    if (r && Array.isArray(r.added)) op.items.forEach((t, i) => { if (r.added[i]) t.id = r.added[i]; });
    confirmOp(op);
    render({ bg: true });
  } catch (e) {
    if (e.offline) {
      S.queue.push(batch);
      const savedOk = LS.set('ttm_queue', S.queue);
      op.items.forEach((t) => { t.queued = true; });
      render({ bg: true });
      toast(savedOk ? 'ยังไม่มีเน็ต เก็บรายการไว้ในเครื่องก่อน จะส่งให้เองเมื่อออนไลน์' : 'ยังไม่มีเน็ต และเก็บลงเครื่องไม่ได้ อย่าเพิ่งปิดหน้านี้นะ');
    } else {
      dropOp(op); render();
      reopenWithError(saved, 'บันทึกไม่สำเร็จ: ' + e.message);
    }
  } finally {
    S.sending--; updateSync();
  }
  refresh(true);
}

async function deleteEntry() {
  const tx = S.form.orig;
  closeSheet();
  deleteTx(tx);
}
async function deleteTx(tx) {
  const id = tx.id;
  const op = { kind: 'delete', tx, confirmed: 0 };
  let undone = false;
  S.ops.push(op); render();
  buzz(15);
  S.sending++; updateSync();
  const done = api('deleteTransaction', { id }).then(() => { confirmOp(op); return true; }, (e) => {
    dropOp(op); render(); toast('ลบไม่สำเร็จ: ' + e.message); return false;
  }).finally(() => { S.sending--; updateSync(); });
  toast('ลบรายการแล้ว', { label: 'เลิกทำ', fn: async () => {
    undone = true;
    const ok = await done;
    if (!ok) return;
    const back = { kind: 'add', items: [{ ...tx, pending: true }], confirmed: 0 };
    S.ops.push(back); render();
    S.sending++; updateSync();
    try {
      await api('restoreTransaction', { id });
      confirmOp(back); toast('กู้คืนแล้ว');
    } catch (e) { dropOp(back); render(); toast(e.message); }
    finally { S.sending--; updateSync(); }
    refresh(true);
  } });
  if (await done && !undone) refresh(true);
}

function keyPress(k) {
  if (S.fxBusy) return;
  const f = S.form;
  const prev = f.amount;
  let a = prev;
  if (k === 'del') a = a.slice(0, -1);
  else if (k === '.') { if (!a.includes('.')) a = (a || '0') + '.'; }
  else {
    if (a.includes('.') && a.split('.')[1].length >= 2) { showEntryError('ใส่ทศนิยมได้สูงสุด 2 ตำแหน่ง'); return; }
    if (a.replace('.', '').length >= 9) return;
    a = a === '0' ? k : a + k;
  }
  if (a === prev) return;
  buzz(4);
  f.amount = a;
  updateAmount(k === 'del' ? 'del' : 'add', !prev && !!a);
}
const NF_INT = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
function updateAmount(mode, woke) {
  const d = $('#amount-display');
  if (!d) return;
  const a = S.form.amount;
  d.classList.toggle('empty', !a);
  let shown = '0';
  if (a) {
    const [i, dec] = a.split('.');
    shown = NF_INT.format(Number(i || 0)) + (a.includes('.') ? '.' + (dec || '') : '');
  }
  const curSym = h('small', null, '฿');
  let amtEl;
  const rm = reduceMotion();
  if (!rm && mode === 'add' && shown.length >= 1) {
    const head = shown.slice(0, -1), tail = h('span', { class: 'amt-ch' }, shown.slice(-1));
    amtEl = h('span', { class: 'amt' }, head, tail);
    d.replaceChildren(curSym, amtEl);
    springEl(tail, [
      { opacity: 0, transform: 'translate3d(0, 62%, 0) scale(.66)' },
      { opacity: 1, transform: 'translate3d(0, -4%, 0) scale(1.06)', offset: 0.62 },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
    ], 210, 'cubic-bezier(.28, 1.28, .52, 1)');
    if (woke) springEl(curSym, [{ transform: 'scale(.78) rotate(-8deg)' }, { transform: 'scale(1.12) rotate(2deg)', offset: 0.55 }, { transform: 'scale(1)' }], 260);
  } else if (!rm && mode === 'preset' && a) {
    const chars = [...shown].map((ch) => h('span', { class: 'amt-ch' }, ch));
    amtEl = h('span', { class: 'amt' }, chars);
    d.replaceChildren(curSym, amtEl);
    chars.forEach((el, i) => {
      if (el.animate) el.animate([
        { opacity: 0, transform: 'translate3d(0, 68%, 0) scale(.7)' },
        { opacity: 1, transform: 'translate3d(0, -5%, 0) scale(1.05)', offset: 0.65 },
        { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
      ], { duration: 240, delay: i * 24, easing: 'cubic-bezier(.28, 1.28, .52, 1)', fill: 'backwards' });
    });
    springEl(curSym, [{ transform: 'scale(.82)' }, { transform: 'scale(1.1)', offset: 0.5 }, { transform: 'scale(1)' }], 240);
  } else if (!a && S.form.amountGuess > 0) {
    // ยอดที่เดาไว้: ตัวจาง ๆ กดบันทึกเลย = ใช้ยอดนี้, กดตัวเลข = พิมพ์ทับ
    amtEl = h('span', { class: 'amt guess' }, '~' + money(S.form.amountGuess));
    d.replaceChildren(curSym, amtEl);
  } else {
    amtEl = h('span', { class: 'amt' }, shown);
    d.replaceChildren(curSym, amtEl);
    if (mode === 'del') {
      springEl(amtEl, [
        { transform: 'translate3d(-6px, 0, 0) scale(.965)' },
        { transform: 'translate3d(0, 0, 0) scale(1)' }
      ], 175);
    }
  }
  const save = $('#entry-save');
  if (save) {
    const g = !a && S.form.amountGuess > 0 ? money(S.form.amountGuess) : null;
    save.replaceChildren(...[h('span', null, 'บันทึก'), Number(a) > 0 ? h('small', { class: 'num' }, '฿' + shown) : g ? h('small', { class: 'num' }, '฿' + g) : null].filter(Boolean));
    if (woke || mode === 'preset') {
      springEl(save, [{ transform: 'scale(.95)' }, { transform: 'scale(1.03)', offset: 0.5 }, { transform: 'scale(1)' }], 250);
    }
  }
  $('#entry-err').hidden = true;
}

// ------------------------------------------------------------ ไอคอนระบบ & หมวดหมู่ (เส้นคมน้ำหนักสม่ำเสมอ ไม่ใช้อีโมจิ)
const UI_ICONS = {
  chevL: '<path d="m14.5 6-6 6 6 6"/>',
  chevR: '<path d="m9.5 6 6 6-6 6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.8-3.8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3.5v3M16 3.5v3M3.5 9.5h17"/>',
  backspace: '<path d="M20 6H9.2a2 2 0 0 0-1.5.7L3.5 12l4.2 5.3a2 2 0 0 0 1.5.7H20a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 20 6z"/><path d="m15.5 9.5-5 5m0-5 5 5"/>',
  ledger: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4.5"/>',
  leaf: '<path d="M19.5 4.5C13 4.5 6.5 7.5 5 15.5c-.2 1.2.8 2.2 2 2 8-1.5 11.5-7 12.5-13z"/><path d="M5 19.5c2.5-3.5 6-6.5 10.5-9"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  edit: '<path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2"/><path d="M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12"/>'
};
function uiIcon(name, size) {
  const s = size || 18;
  const span = h('span', { class: 'svg-ic', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${UI_ICONS[name]}</svg>`;
  return span;
}

const ICONS = {
  food: { h: 22, d: '<path d="M4 12.5h16a8 8 0 0 1-16 0z"/><path d="M3 12.5h18M9 20.5h6"/><path d="M9.5 8.5c0-1.5 1.2-2.2 1.2-3.5M13.5 8.5c0-1.5 1.2-2.2 1.2-3.5"/>' },
  coffee: { h: 30, d: '<path d="M5 9h11v4.5a5.5 5.5 0 0 1-11 0z"/><path d="M16 10h1.8a2.5 2.5 0 0 1 0 5H16"/><path d="M4.5 19.5h12"/><path d="M8.5 5v1.8M12.5 5v1.8"/>' },
  drink: { h: 15, d: '<path d="M7 8.5h10l-1.2 11a1.5 1.5 0 0 1-1.5 1.3H9.7a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M5.5 8.5h13M12.5 8.5 14 3.5h2.5"/>' },
  car: { h: 210, d: '<path d="M5.5 11 7.3 6.3a1.8 1.8 0 0 1 1.7-1.1h6a1.8 1.8 0 0 1 1.7 1.1L18.5 11"/><rect x="3.5" y="11" width="17" height="6" rx="2"/><path d="M6 17v2.2M18 17v2.2"/><circle cx="7.5" cy="14" r=".9" fill="currentColor" stroke="none"/><circle cx="16.5" cy="14" r=".9" fill="currentColor" stroke="none"/>' },
  home: { h: 265, d: '<path d="M3.5 10.5 12 3.8l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-5.5h-5v5.5H5A1.5 1.5 0 0 1 3.5 19z"/>' },
  bill: { h: 45, d: '<path d="M13 3 5.5 13.5h5.8L10.5 21 18 10.5h-5.8z"/>' },
  phone: { h: 215, d: '<rect x="6.5" y="3" width="11" height="18" rx="2.5"/><path d="M11 17.8h2"/>' },
  sub: { h: 330, d: '<rect x="3.5" y="5" width="17" height="12" rx="2.5"/><path d="m10.5 8.8 4.2 2.2-4.2 2.2z"/><path d="M8.5 20h7"/>' },
  game: { h: 275, d: '<rect x="3" y="7.5" width="18" height="10" rx="4.5"/><path d="M8 10.5v4M6 12.5h4"/><circle cx="15.2" cy="11.3" r=".9" fill="currentColor" stroke="none"/><circle cx="17.2" cy="13.3" r=".9" fill="currentColor" stroke="none"/>' },
  shop: { h: 340, d: '<path d="M5.5 8.5h13l-1 11a1.5 1.5 0 0 1-1.5 1.3H8a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M9 8.5V6.8a3 3 0 0 1 6 0v1.7"/>' },
  study: { h: 195, d: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v15H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 18.5A2 2 0 0 1 6.5 16.5H19"/><path d="M8.5 8h6.5"/>' },
  health: { h: 0, d: '<path d="M12 20s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M12 9.5v4M10 11.5h4"/>' },
  gadget: { h: 185, d: '<path d="M4.5 14.5V12a7.5 7.5 0 0 1 15 0v2.5"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.8"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.8"/>' },
  gift: { h: 350, d: '<rect x="4.5" y="9.5" width="15" height="10.5" rx="1.8"/><path d="M3.5 9.5h17M12 9.5V20"/><path d="M12 9.5c-1.8-3.5-5-3.8-5-1.6S10 9.5 12 9.5c2 0 5 .8 5-1.6s-3.2-1.9-5 1.6z"/>' },
  fun: { h: 300, d: '<path d="M4 8.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 3v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-3z"/><path d="M9.5 6.5v11" stroke-dasharray="2 2.5"/>' },
  pet: { h: 35, d: '<circle cx="6.5" cy="10" r="1.6"/><circle cx="10" cy="6.5" r="1.6"/><circle cx="14" cy="6.5" r="1.6"/><circle cx="17.5" cy="10" r="1.6"/><path d="M12 11.5c-2.8 0-5 3.3-5 5.6 0 1.4 1.3 2.3 2.8 1.9l2.2-.6 2.2.6c1.5.4 2.8-.5 2.8-1.9 0-2.3-2.2-5.6-5-5.6z"/>' },
  salary: { h: 145, d: '<rect x="3" y="6" width="18" height="12" rx="2.2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>' },
  work: { h: 160, d: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.2"/><path d="M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7M3.5 12.2h17"/>' },
  refund: { h: 175, d: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>' },
  transfer: { h: 225, d: '<path d="M4.5 8.5h15l-3.5-3.5M19.5 15.5h-15L8 19"/>' },
  saving: { h: 150, d: '<ellipse cx="12" cy="6.5" rx="6.8" ry="2.5"/><path d="M5.2 6.5v5.2c0 1.4 3 2.5 6.8 2.5s6.8-1.1 6.8-2.5V6.5"/><path d="M5.2 11.7V17c0 1.4 3 2.5 6.8 2.5s6.8-1.1 6.8-2.5v-5.3"/>' },
  bank: { h: 218, d: '<path d="M3.5 9.5 12 4.5l8.5 5"/><path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 19.5h17"/>' },
  shirt: { h: 25, d: '<path d="M8.5 4 4 6.5l1.8 4L8 9.6V20h8V9.6l2.2.9L20 6.5 15.5 4a3.5 3.5 0 0 1-7 0z"/>' },
  beauty: { h: 320, d: '<path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z"/><path d="M17.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>' },
  cart: { h: 120, d: '<path d="M3.5 4.5h2.2l2 10.5h10.2l1.8-7.5H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>' },
  wifi: { h: 200, d: '<path d="M4 9.5a11.5 11.5 0 0 1 16 0M6.8 12.6a7.5 7.5 0 0 1 10.4 0M9.6 15.6a3.5 3.5 0 0 1 4.8 0"/><circle cx="12" cy="18.8" r=".9" fill="currentColor" stroke="none"/>' },
  loan: { h: 30, d: '<circle cx="15" cy="7.5" r="3"/><path d="M3.5 14.5h3l3.2-1.2a2 2 0 0 1 1.6.1l3.2 1.6a1.3 1.3 0 0 1-1 2.4l-3-.8"/><path d="M6.5 14.5V20M6.5 19h5.8a3 3 0 0 0 1.6-.5l5.6-3.8a1.4 1.4 0 0 0-1.6-2.3l-3 1.8"/>' },
  fee: { h: 50, d: '<path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>' },
  more: { h: 220, d: '<circle cx="6.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>' },
  plus: { h: 220, d: '<path d="M12 5.5v13M5.5 12h13"/>' }
};
// ชื่อหมวด/ชื่อปุ่มจดเร็ว → ไอคอน (ข้อแรกที่ตรงชนะ เรียงจากเจาะจงไปกว้าง) รองรับทั้งไทย อังกฤษ และชื่อร้านที่ใช้บ่อย
// ไม่ตรงข้อไหนเลย = แสดงตัวอักษรตัวแรกแทน  เพิ่มหมวดใหม่ให้เพิ่มคำตรงนี้
const CAT_ICON_RULES = [
  [/ชาบู|หมูกระทะ|ปิ้งย่าง|บุฟเฟ่ต์|buffet/i, 'food'],
  [/กาแฟ|coffee|cafe|คาเฟ่|ลาเต้|อเมริกาโน่|starbucks|สตาร์บัค|amazon/i, 'coffee'],
  [/ชานม|ชาไข่มุก|ชาเย็น|เครื่องดื่ม|น้ำปั่น|drink|^ชา|^น้ำ|น้ำเปล่า|น้ำดื่ม|น้ำอัดลม|โค้ก|coke|เบียร์|beer/i, 'drink'],
  [/lotus|โลตัส|makro|แม็คโคร|แมคโคร|big ?c|บิ๊กซี|tops|ท็อปส์|7-?11|เซเว่น|family ?mart|แฟมิลี่มาร์ท|cj ?more|lawson|ลอว์สัน|ซุปเปอร์|super ?market|grocer|ของสด|ตลาด|betagro|เบทาโกร|villa|วิลล่า|gourmet/i, 'cart'],
  [/อาหาร|ข้าว|กิน|ก๋วยเตี๋ยว|food|ขนม|ของกิน|มื้อ|ลูกชิ้น|หมู|ไก่|ส้มตำ|meal|snack|restaurant|ร้านอาหาร|delivery|เดลิเวอรี|grab ?food|line ?man|lineman|food ?panda/i, 'food'],
  [/เดินทาง|transport|travel ?fare|grab|bolt|วิน|รถ|bts|mrt|bus|train|แท็กซี่|taxi|น้ำมัน|fuel|gas|petrol|ทางด่วน|toll|จอดรถ|parking|ค่าตั๋วรถ/i, 'car'],
  [/ห้อง|เช่า|หอพัก|บ้าน|rent|condo|คอนโด/i, 'home'],
  [/3bb|fiber|ไฟเบอร์|เน็ตบ้าน|internet|wifi|ไวไฟ|เราเตอร์|router|broadband/i, 'wifi'],
  [/มือถือ|โทรศัพท์|ค่าโทร|ซิม|sim|เน็ต|ais|dtac|true ?move|ทรูมูฟ|mobile|phone/i, 'phone'],
  [/ค่าไฟ|ไฟฟ้า|ค่าน้ำ|ประปา|บิล|bill|utilit|electric|water/i, 'bill'],
  [/subscri|spotify|netflix|youtube|icloud|สมาชิก|premium|disney|chatgpt|claude/i, 'sub'],
  [/เกม|game|steam|playstation|nintendo|ps5|valorant|rov/i, 'game'],
  [/หูฟัง|gadget|อุปกรณ์|ไอที|\bit\b|คอม|มือถือใหม่|electronic|อิเล็กทรอนิกส์/i, 'gadget'],
  [/เสื้อผ้า|เสื้อ|กางเกง|กระโปรง|รองเท้า|clothing|clothes|fashion|shoes|uniqlo|ยูนิโคล่/i, 'shirt'],
  [/beauty|ความงาม|เครื่องสำอาง|cosmetic|สกินแคร์|skin ?care|makeup|เมคอัพ|ตัดผม|ทำผม|ร้านผม|ทำเล็บ|nail|สปา|spa|salon|ซาลอน|watsons|วัตสัน|eve ?and ?boy|อีฟแอนด์บอย/i, 'beauty'],
  [/ช้อป|shop|ของใช้|ผ้า|lazada|shopee|ของแต่ง|mall|มอลล์|ห้าง|central|เซ็นทรัล|emporium|siam|สยาม|robinson|โรบินสัน|ikea|อิเกีย/i, 'shop'],
  [/เรียน|หนังสือ|ค่าเทอม|การศึกษา|study|ติว|education|school|course|tuition|university|มหาลัย/i, 'study'],
  [/ยา|หมอ|โรงพยาบาล|สุขภาพ|health|คลินิก|ฟิตเนส|fitness|gym|ยิม|hospital|clinic|pharmacy|ทำฟัน|dental/i, 'health'],
  [/ของขวัญ|gift|ทำบุญ|บริจาค|ให้เพื่อน|donat|charity/i, 'gift'],
  [/เที่ยว|travel|trip|ตั๋ว|หนัง|บันเทิง|คอนเสิร์ต|entertain|movie|cinema|concert|ticket|major|sf ?cinema/i, 'fun'],
  [/แมว|หมา|สัตว์|pet/i, 'pet'],
  [/ผ่อน|หนี้|ยืม|กู้|loan|debt|credit|บัตรเครดิต|installment|งวด/i, 'loan'],
  [/ค่าธรรมเนียม|ธรรมเนียม|fee|ภาษี|tax|ค่าปรับ|ประกัน|insurance/i, 'fee'],
  [/เงินเดือน|salary|ที่บ้าน|ค่าขนม|พ่อ|แม่|income|pocket/i, 'salary'],
  [/เสริม|ฟรีแลนซ์|freelance|ขาย|งาน|โบนัส|bonus|side ?job|sell/i, 'work'],
  [/คืน|refund|ดอกเบี้ย|ปันผล|cashback|interest|dividend/i, 'refund'],
  [/โอน|transfer/i, 'transfer'],
  [/ออม|เก็บ|saving|ลงทุน|invest/i, 'saving'],
  [/^อื่น|other|misc/i, 'more']
];
function catIconKey(name) {
  for (const [re, key] of CAT_ICON_RULES) if (re.test(name || '')) return key;
  return null;
}
function catHue(name) {
  const key = catIconKey(name);
  if (key) return ICONS[key].h;
  let hue = 0;
  for (const ch of String(name || '')) hue = (hue * 31 + ch.codePointAt(0)) % 360;   // หมวดเดิมได้สีเดิมเสมอ
  return hue;
}
function catInitial(name) {
  return (String(name || '?').trim().replace(/^[เแโใไ]+/, '') || '?').slice(0, 1);   // ข้ามสระหน้า
}
function svgIcon(key, size) {
  const s = size || 18;
  const span = h('span', { class: 'svg-ic', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[key].d}</svg>`;
  return span;
}
// ไอคอนกะทัดรัดบนป้ายเลือกหมวดในแผ่นจด: เส้นหมึกเรียบคม ไม่ใช้สีรุ้งพาสเทล
function catPillIcon(name, key) {
  key = key || catIconKey(name);
  const box = h('span', { class: 'ci-s', 'aria-hidden': 'true', style: name ? `--h:${catHue(name)}` : null });
  if (key) box.append(svgIcon(key, 16));
  else box.append(h('b', null, catInitial(name)));
  return box;
}

// วันเวลา: แถบวันให้จิ้ม + ช่วงเวลาสำเร็จรูป แทน datetime picker ของมือถือ
const TIME_SLOTS = [['เช้า', '08:00'], ['เที่ยง', '12:00'], ['บ่าย', '15:00'], ['เย็น', '18:00'], ['ค่ำ', '21:00']];
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowHM = () => nowLocal().slice(11, 16);
function whenLabel(f) {
  const [d, t] = f.dateTime.split('T');
  const day = dayLabel(d);
  if (f.timeNow && d === ymdOf(new Date())) return `${day} · ตอนนี้`;
  const slot = TIME_SLOTS.find((s) => s[1] === t);
  return `${day} · ${slot ? slot[0] + ' ' : ''}${t} น.`;
}
function shiftTime(t, mins) {
  const [hh, mm] = t.split(':').map(Number);
  let x = (hh * 60 + mm + mins) % 1440; if (x < 0) x += 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}
function whenPanel(f, set) {
  const [d, t] = f.dateTime.split('T');
  const today = new Date();
  const days = [];
  for (let i = 0; i < 14; i++) { const x = new Date(); x.setDate(today.getDate() - i); days.push(x); }
  const dayBtn = (x) => {
    const ymd = ymdOf(x);
    const i = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(x.getFullYear(), x.getMonth(), x.getDate())) / 864e5);
    return h('button', { type: 'button', class: 'day-chip', 'aria-pressed': String(ymd === d),
      // จดย้อนหลัง: ตั้งเวลาเป็นเวลาที่มักจ่ายรายการนี้ (เรียนจากที่เคยจด) ไม่รู้ค่อยใช้เที่ยง
      onclick: () => set({ dateTime: ymd + 'T' + (f.timeNow && i !== 0 ? (usualTime(f) || '12:00') : f.dateTime.slice(11, 16)), timeNow: f.timeNow && i === 0, snapUsual: f.timeNow && i !== 0 }, true, { day: ymd }) },
      h('span', { class: 'dw' }, i === 0 ? 'วันนี้' : i === 1 ? 'เมื่อวาน' : TH_DAYS[x.getDay()]),
      h('b', { class: 'num' }, x.getDate()),
      h('span', { class: 'dm' }, TH_MONTHS[x.getMonth()]));
  };
  const strip = h('div', { class: 'day-strip' }, days.map(dayBtn));
  if (!days.some((x) => ymdOf(x) === d)) {        // วันที่เลือกเก่ากว่า 2 สัปดาห์: โชว์ไว้หน้าสุด
    const [y, m, dd] = d.split('-').map(Number);
    strip.prepend(dayBtn(new Date(y, m - 1, dd)));
  }
  const other = h('input', { type: 'date', class: 'sr-date', 'aria-label': 'เลือกวันอื่น', max: ymdOf(today), value: d,
    onchange: (e) => { if (e.target.value) set({ dateTime: e.target.value + 'T' + f.dateTime.slice(11, 16), timeNow: false }); } });
  strip.append(h('label', { class: 'day-chip other' }, h('span', { class: 'dw' }, 'วันอื่น'), h('b', null, uiIcon('calendar', 18)), h('span', { class: 'dm' }, 'ปฏิทิน'), other));
  other.addEventListener('click', () => { try { other.showPicker(); } catch (e) { /* บาง browser เปิดเอง */ } });

  const isToday = d === ymdOf(today);
  const usual = usualTime(f);
  const slots = h('div', { class: 'chips' },
    isToday ? h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!!f.timeNow), onclick: () => set({ dateTime: d + 'T' + nowHM(), timeNow: true }) }, 'ตอนนี้') : null,
    usual && !TIME_SLOTS.some((x) => x[1] === usual) ? h('button', { type: 'button', class: 'chip usual', 'aria-pressed': String(!f.timeNow && t === usual),
      onclick: () => set({ dateTime: d + 'T' + usual, timeNow: false }) }, `ปกติ ${usual}`) : null,
    TIME_SLOTS.map(([lbl, hm]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!f.timeNow && t === hm),
      onclick: () => set({ dateTime: d + 'T' + hm, timeNow: false }) }, `${lbl} ${hm.slice(0, 2)}`)));
  const step = (mins, label) => h('button', { type: 'button', class: 'step', 'aria-label': label,
    onclick: () => set({ dateTime: f.dateTime.slice(0, 11) + shiftTime(f.dateTime.slice(11, 16), mins), timeNow: false }) }, mins > 0 ? '+' : '−');
  // ช่องชั่วโมง/นาที แตะแล้วพิมพ์ได้เลย (ชั่วโมงครบ 2 หลักจะข้ามไปช่องนาทีให้)
  const tin = (val, label) => h('input', { class: 'tf-in num', type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': label, value: val });
  const hIn = tin(t.slice(0, 2), 'ชั่วโมง'), mIn = tin(t.slice(3, 5), 'นาที');
  const commit = () => {
    const hh = Math.min(23, Math.max(0, parseInt(hIn.value, 10) || 0));
    const mm = Math.min(59, Math.max(0, parseInt(mIn.value, 10) || 0));
    f.dateTime = d + 'T' + pad(hh) + ':' + pad(mm);
    f.timeNow = false;
    const pill = $('.when-pill .when-txt');
    if (pill) pill.textContent = whenLabel(f);
  };
  for (const inp of [hIn, mIn]) {
    // แตะแล้วพิมพ์ทับได้เลย: ตัวเลขตัวแรกที่พิมพ์จะล้างค่าเดิมก่อน
    inp.addEventListener('focus', () => { inp._fresh = true; try { inp.select(); } catch (e) { /* ignore */ } });
    inp.addEventListener('beforeinput', (e) => {
      if (inp._fresh && e.inputType === 'insertText') { inp.value = ''; }
      inp._fresh = false;
    });
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 2);
      commit();
      if (inp === hIn && inp.value.length === 2) mIn.focus();
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('blur', () => { commit(); inp.value = pad(inp === hIn ? f.dateTime.slice(11, 13) : f.dateTime.slice(14, 16)); });
  }
  const fine = h('div', { class: 'time-fine' },
    h('div', { class: 'tf-group' }, step(-60, 'ลดชั่วโมง'), h('div', { class: 'tf-val' }, hIn, h('span', null, 'ชม.')), step(60, 'เพิ่มชั่วโมง')),
    h('b', { class: 'tf-colon' }, ':'),
    h('div', { class: 'tf-group' }, step(-5, 'ลด 5 นาที'), h('div', { class: 'tf-val' }, mIn, h('span', null, 'นาที')), step(5, 'เพิ่ม 5 นาที')));
  return h('div', { class: 'when-panel' },
    h('span', { class: 'lbl' }, 'วันไหน'), strip,
    h('span', { class: 'lbl' }, 'กี่โมง'), slots, fine, h('p', { class: 'hint tf-hint' }, 'แตะตัวเลขเพื่อพิมพ์เวลาเองได้'),
    h('button', { type: 'button', class: 'btn when-done', onclick: () => set({ whenOpen: false }) }, 'เสร็จ'));
}

// ------------------------------------------------------------ ผู้ช่วยตอนจด (algorithm อยู่ใน guess.js)
// f.catBy / f.noteBy = ใครเป็นคนใส่: 'guess' (แอพเดา) | 'note' (เดาหมวดจากโน้ต) | 'preset' | 'sug' (แตะโน้ตที่เคยจด) | 'user'
// ของที่แอพใส่เอง แอพเปลี่ยนให้ได้ ของที่เธอเลือกเอง แอพไม่แตะ
let gsMemo = { items: null, M: null };
// สร้างโมเดลรอไว้ตอนเครื่องว่าง: เปิดแผ่นจดแล้วเดาได้ทันที ไม่ไปแย่งจังหวะ animation ตอนเปิด
const warmGuess = () => (window.requestIdleCallback || ((fn) => setTimeout(fn, 200)))(() => { if (!sheetOpen()) guessModel(); });
function guessModel() {
  if (!S.boot) return null;
  const items = historyItems();
  if (gsMemo.items === items) return gsMemo.M;
  let M = null;
  try { M = gsBuild(items); } catch (e) { console.error(e); }
  gsMemo = { items, M };
  return M;
}
function formCtx(f) {
  const dt = f.timeNow ? nowLocal() : f.dateTime;
  const day = insDayNum(dt.slice(0, 10));
  return { day, minute: +dt.slice(11, 13) * 60 + +dt.slice(14, 16), dow: insDow(day) };
}
const GUESS_FILL = 0.6;   // มั่นใจ ≥60% ถึงกรอกให้ (เจ้าของอยากให้เดาน้อยแต่ชัวร์) ต่ำกว่านี้โชว์แค่ชิปให้แตะ
function applyGuess(f, g, cur) {
  const ref = cur || f;
  f.category = g.category; f.note = g.note; f.customCat = false; f.subCategory = '';
  if (!ref.walletTouched) f.wallet = g.wallet && walletNames().includes(g.wallet) ? g.wallet : walletForCategory(g.category, ref.wallet);
  f.amountGuess = g.amount > 0 ? g.amount : null;
  f.guessKey = g.key; f.catBy = 'guess'; f.noteBy = 'guess';
}
function clearGuess(f) {
  if (f.catBy === 'guess') { f.category = ''; f.catBy = null; }
  if (f.noteBy === 'guess') { f.note = ''; f.noteBy = null; }
  f.amountGuess = null; f.guessKey = null;
}
// เดาใหม่ได้เมื่อยังไม่ได้เลือกเอง (เปิดแผ่นจด, เปลี่ยนชนิด, เปลี่ยนวันเวลา)
function autoGuess(f) {
  if (f.editId || f.type === 'Transfer') { f.guesses = []; return; }
  const free = (b) => !b || b === 'guess';
  const M = guessModel();
  f.guesses = gsPredict(M, f.type, formCtx(f), 3);
  f.guessAcc = M && M.tried >= 10 ? { hits: M.hits1, tried: M.tried } : null;
  if (!free(f.catBy) || !free(f.noteBy)) return;
  const top = f.guesses[0];
  if (top && top.prob >= GUESS_FILL) applyGuess(f, top);
  else clearGuess(f);
}
// หลัง set() ในแผ่นจด: ตามแก้ของที่แอพเดาไว้
function guessReact(f, patch) {
  delete f.snapUsual;
  if (f.editId) return;
  if ('type' in patch) {
    if (f.noteBy === 'guess') { f.note = ''; f.noteBy = null; }
    f.catBy = null; f.amountGuess = null; f.guessKey = null;
    autoGuess(f);
  } else if ('dateTime' in patch && f.catBy !== 'preset') {
    autoGuess(f);   // จดย้อนหลัง/เปลี่ยนเวลา: เดาใหม่ตามเวลานั้น (ถ้ายังไม่ได้เลือกเอง)
    if (f.catBy === 'user') guessInCat(f);
    // กดวันย้อนหลัง: เดาโน้ตได้แล้ว เวลาปกติอาจแม่นขึ้น (ทั้งหมวด 08:35 → อเมริกาโน่ 08:25)
    if (patch.snapUsual) { const u = usualTime(f); if (u) f.dateTime = f.dateTime.slice(0, 11) + u; }
  } else if (patch.catBy === 'user') {
    guessInCat(f);
  }
}
// เลือกหมวดเองแล้ว: ถ้าโน้ตยังว่าง/เป็นของที่เดา เติมรายการที่น่าจะเป็นที่สุดของหมวดนั้นตอนนี้ (แตะกาแฟ → อเมริกาโน่ ~55)
function guessInCat(f) {
  const M = guessModel();
  if (f.noteBy === 'guess') { f.note = ''; f.noteBy = null; }
  f.guessKey = null; f.amountGuess = null;
  if (!f.note) {
    const g = gsPredict(M, f.type, Object.assign(formCtx(f), { cat: (f.category || '').trim() }), 1)[0];
    if (g) {
      f.note = g.note; f.noteBy = 'guess'; f.guessKey = g.key;
      if (!f.amount && g.amount > 0) f.amountGuess = g.amount;
      if (!f.walletTouched && g.wallet && walletNames().includes(g.wallet)) f.wallet = g.wallet;
      return;
    }
  }
  const info = gsLabelInfo(M, f.type, f.category, f.note);
  f.amountGuess = !f.amount && info && info.n >= 2 ? info.amount : null;
}
// พิมพ์โน้ต → เดาหมวด (ถ้าหมวดยังเป็นของที่แอพเลือก) + ยอดครั้งก่อน ๆ ของโน้ตนี้ แล้วอัปเดตแค่ส่วนที่เกี่ยว ไม่วาดแผ่นจดใหม่
function noteToCategory(f) {
  if (f.editId || f.type === 'Transfer') return;
  const M = guessModel();
  if (f.catBy !== 'user' && f.catBy !== 'preset' && f.note.trim()) {
    const c = gsCatFromNote(M, f.type, f.note);
    if (c && (c.exact || c.prob >= 0.6) && c.category !== f.category) {
      f.category = c.category; f.catBy = 'note'; f.customCat = false; f.subCategory = '';
      if (!f.walletTouched) {
        const info = gsLabelInfo(M, f.type, f.category, f.note);
        f.wallet = info && info.wallet && walletNames().includes(info.wallet) ? info.wallet : walletForCategory(f.category, f.wallet);
      }
    }
  }
  const info = gsLabelInfo(M, f.type, f.category, f.note);
  if (!f.amount) { f.amountGuess = info && info.n >= 2 ? info.amount : null; updateAmount(false); }
  syncSheetCat(f);
}
function noteCatText(f) { return `หมวด ${f.category} · เดาจากโน้ต`; }
function syncSheetCat(f) {
  const sheet = $('#sheet');
  if (!sheet) return;
  sheet.querySelectorAll('.cat-flow .cat-pill[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(!f.customCat && b.dataset.cat === f.category)));
  sheet.querySelectorAll('[data-wgroup="main"] .chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.wallet === f.wallet)));
  const c = sheet.querySelector('.sheet-ctx');
  if (c) c.replaceChildren(sheetCtx(f));
  const nc = $('#note-cat');
  if (nc) { nc.hidden = f.catBy !== 'note'; nc.textContent = f.catBy === 'note' ? noteCatText(f) : ''; }
}
function sheetCtx(f) {
  return f.type === 'Transfer'
    ? h('span', null, h('b', null, f.wallet || 'เลือกกระเป๋า'), ' → ', h('b', null, f.toWallet || 'ปลายทาง'))
    : h('span', null, h('b', null, f.wallet || 'เลือกกระเป๋า'), ' · ', f.category ? h('b', null, f.category) : 'ยังไม่เลือกหมวด',
      f.catBy === 'guess' ? h('i', { class: 'ctx-guess' }, ' · แอพเดาให้') : null);
}
// เวลาที่มักจ่ายรายการที่เลือกอยู่ (ใช้ตอนจดย้อนหลัง)
const usualTime = (f) => (f.type === 'Transfer' ? null : gsUsualTime(guessModel(), f.type, f.category, f.note));
function guessRow(f, set) {
  const chips = f.guesses.map((g) => {
    const k = catIconKey(g.note) || catIconKey(g.category);
    return h('button', { type: 'button', class: 'stamp guess', 'aria-pressed': String(f.guessKey === g.key), onclick: () => {
      buzz(6);
      const patch = {};
      applyGuess(patch, g, f);
      patch.walletTouched = f.walletTouched;
      if (f.walletTouched) delete patch.wallet;
      set(patch, true, { cat: g.category });
    } },
      k ? h('span', { class: 'st-ic', 'aria-hidden': 'true' }, svgIcon(k, 15)) : null,
      h('span', { class: 'st-txt' }, h('b', null, g.note || g.category), h('span', { class: 'num' }, g.amount > 0 ? '~฿' + money(g.amount) : g.category)));
  });
  if (f.catBy === 'guess') chips.push(h('button', { type: 'button', class: 'stamp guess no', onclick: () => { buzz(5); clearGuess(f); set({}); } },
    h('span', { class: 'st-txt' }, h('b', null, 'ไม่ใช่'), h('span', null, 'ล้างที่เดา'))));
  const acc = f.guessAcc ? `เดาถูก ${Math.round(f.guessAcc.hits / f.guessAcc.tried * 100)}% จาก ${f.guessAcc.tried} ครั้งล่าสุด` : 'ยิ่งจดเยอะ ยิ่งเดาแม่น';
  return h('div', { class: 'sec' }, h('div', { class: 'sec-row' }, h('span', { class: 'lbl' }, 'แอพเดาให้'), h('span', { class: 'guess-acc' }, acc)),
    h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'แอพเดาให้' }, chips));
}

function renderSheet() {
  const f = S.form;
  const fx = S.sheetFx || {};
  S.sheetFx = null;
  const set = (patch, rerender = true, anim) => {
    Object.assign(f, patch);
    guessReact(f, patch);
    if (rerender) {
      const sh = $('#sheet');
      if (sh) sh.classList.remove('opening');   // กัน animation ตอนเปิดเล่นซ้ำถ้าผู้ใช้กดตัวเลือกเร็วกว่า 480ms
      S.sheetFx = anim || null;
      const y = $('.sheet-scroll') ? $('.sheet-scroll').scrollTop : 0;
      renderSheet();
      $('.sheet-scroll').scrollTop = y;
    }
  };
  const types = ['Expense', 'Income', 'Transfer'];
  const idx = types.indexOf(f.type);
  const segBlob = h('span', { class: 'seg-blob' });
  const segThumb = h('span', { class: 'seg-thumb', 'aria-hidden': 'true' }, segBlob);
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'ชนิดรายการ', 'data-type': f.type },
    segThumb,
    types.map((t) => h('button', {
      type: 'button', 'aria-pressed': String(f.type === t), disabled: f.editId && f.legacy ? true : null,
      onclick: () => { if (f.type !== t) { buzz(6); set({ type: t, category: '', subCategory: '', customCat: false, split: false, topup: false }, true, { type: t }); } }
    }, TYPE_LABEL[t])));
  const from = S.segPrev === null ? idx : S.segPrev;
  if (from !== idx && !reduceMotion()) {
    seg.style.setProperty('--i', from);
    requestAnimationFrame(() => requestAnimationFrame(() => seg.style.setProperty('--i', idx)));
    springEl(segBlob, [
      { transform: 'scale3d(1, 1, 1)' },
      { transform: 'scale3d(1.24, .88, 1)', offset: 0.38 },
      { transform: 'scale3d(.96, 1.03, 1)', offset: 0.78 },
      { transform: 'scale3d(1, 1, 1)' }
    ], 340);
  } else {
    seg.style.setProperty('--i', idx);
  }
  S.segPrev = idx;

  const section = (label, ...kids) => h('div', { class: 'sec' }, h('span', { class: 'lbl' }, label), ...kids);
  const walletChips = (selected, onPick, exclude, group) => h('div', { class: 'chips scroll', 'data-wgroup': group || 'main' },
    walletNames().filter((n) => n !== exclude).map((n) => h('button', {
      type: 'button', class: 'chip', 'data-wallet': n, 'aria-pressed': String(n === selected),
      onclick: () => { buzz(5); onPick(n); }
    }, n)));

  const body = [];
  // วันเวลา: แสดงเป็นปุ่มเดียว แตะแล้วกางให้เลือก
  // แถวบนสุด: ปุ่มวันเวลา + กล่องแจ้งเตือน (เห็นทันทีโดยไม่ต้องเลื่อนลงไปหา)
  body.push(h('div', { class: 'when-row' },
    h('button', { type: 'button', class: 'when-pill' + (f.whenOpen ? ' open' : ''), 'aria-expanded': String(!!f.whenOpen),
      onclick: () => set({ whenOpen: !f.whenOpen }, true, !f.whenOpen ? { panel: '.when-panel' } : null) },
      uiIcon('clock', 15), h('span', { class: 'when-txt' }, whenLabel(f)), h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 14))),
    h('p', { class: 'err', id: 'entry-err', role: 'alert', hidden: true })));
  if (f.whenOpen) body.push(whenPanel(f, set));

  // แอพเดาให้: 3 ตัวเลือกที่น่าจะเป็นที่สุดตอนนี้ (ตัวแรกกรอกให้แล้ว) แตะเพื่อเปลี่ยน หรือ "ไม่ใช่" เพื่อล้าง
  if (!f.editId && f.type !== 'Transfer' && f.guesses && f.guesses.length) body.push(guessRow(f, set));

  // ปุ่มจดเร็ว (เรียงตามที่ตั้งไว้ในหน้าจัดการ) + ลิงก์ไปจัดการ
  const presets = presetList().filter((p) => p.type === f.type);
  if (!f.editId && (presets.length || f.type !== 'Transfer')) {
    const manage = h('button', { type: 'button', class: 'sec-link', onclick: () => { buzz(5); openPresetManager(); } }, 'จัดการ');
    body.push(h('div', { class: 'sec' }, h('div', { class: 'sec-row' }, h('span', { class: 'lbl' }, 'จดเร็ว'), manage),
      presets.length ? h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'จดเร็ว' }, presets.map((p) => {
        const pk = presetIcon(p);
        return h('button', {
          type: 'button', class: 'stamp', 'data-preset': p.label, onclick: () => {
            buzz(6);
            const before = f.wallet;
            const patch = {};
            applyPreset(patch, p, f);
            Object.assign(patch, { catBy: 'preset', noteBy: 'preset', amountGuess: null, guessKey: null });
            set(patch, true, { preset: p.label, cat: p.category, wallet: patch.wallet !== before ? patch.wallet : null });
          }
        },
          pk ? h('span', { class: 'st-ic', 'aria-hidden': 'true' }, svgIcon(pk, 15)) : null,
          h('span', { class: 'st-txt' }, h('b', null, p.label), h('span', { class: 'num' }, p.amount ? '฿' + money(p.amount) : p.category)));
      })) : h('p', { class: 'hint' }, 'ยังไม่มีปุ่มจดเร็ว จดรายการแล้วกด "เก็บเป็นปุ่มจดเร็ว" ใต้ช่องโน้ตได้เลย')));
  }

  if (f.type === 'Transfer') {
    body.push(section('จากกระเป๋า', walletChips(f.wallet, (n) => set({ wallet: n }, true, { wallet: n, wgroup: 'from' }), null, 'from')));
    body.push(section('ไปกระเป๋า', walletChips(f.toWallet, (n) => set({ toWallet: n }, true, { wallet: n, wgroup: 'to' }), f.wallet, 'to')));
    const tc = categoriesFor('Transfer');
    if (tc.length > 1) body.push(section('หมวด', h('div', { class: 'chips' }, tc.map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(c === (f.category || 'โอนย้าย')), onclick: () => set({ category: c }) }, c)))));
  } else {
    // หมวดโฉมใหม่: ป้ายหมวดกะทัดรัด เห็นชื่อเต็ม ไม่บังส่วนเลือกกระเป๋าด้านล่าง
    const all = categoriesFor(f.type);
    if (f.category && !f.customCat && !all.includes(f.category)) all.unshift(f.category);
    const TOP = 8;
    let cats = f.showAllCats ? all : all.slice(0, TOP);
    if (!f.showAllCats && f.category && !cats.includes(f.category) && all.includes(f.category)) cats = [...cats, f.category];
    const pill = (label, ico, pressed, onclick, cls, catName) => h('button', {
      type: 'button', class: 'cat-pill' + (cls ? ' ' + cls : ''), 'data-cat': catName || null, 'aria-pressed': pressed === null ? null : String(pressed), onclick
    }, ico, h('span', null, label));
    const flow = h('div', { class: 'cat-flow' },
      cats.map((c) => pill(c, catPillIcon(c), !f.customCat && c === f.category, () => {
        buzz(5);
        const nextW = f.walletTouched || f.editId ? f.wallet : walletForCategory(c, f.wallet);
        set({
          category: c, subCategory: f.category === c ? f.subCategory : '', customCat: false, wallet: nextW, catBy: 'user'
        }, true, { cat: c, wallet: nextW !== f.wallet ? nextW : null });
      }, null, c)),
      all.length > cats.length ? pill(`ดูเพิ่ม (${all.length - cats.length})`, catPillIcon('', 'more'), null, () => set({ showAllCats: true }, true, { moreCats: TOP }), 'ghost') : null,
      f.showAllCats && all.length > TOP ? pill('ย่อลง', h('span', { class: 'ci-s' }, uiIcon('chevL', 14)), null, () => set({ showAllCats: false }), 'ghost') : null,
      pill('หมวดใหม่', catPillIcon('', 'plus'), !!f.customCat, () => set({ customCat: true, category: '', catBy: 'user' }, true, { panel: '#custom-cat-in' }), 'ghost'));
    body.push(section('หมวด', flow,
      f.customCat ? h('input', { class: 'input', id: 'custom-cat-in', type: 'text', maxlength: '50', 'aria-label': 'ชื่อหมวดใหม่', placeholder: 'พิมพ์ชื่อหมวดใหม่', value: f.category, oninput: (e) => { f.category = e.target.value; } }) : null));
    body.push(section(f.type === 'Income' ? 'เข้ากระเป๋า' : 'จ่ายจากกระเป๋า',
      f.legacy && !f.wallet ? h('p', { class: 'hint' }, 'ประวัติเดิมไม่มีข้อมูลกระเป๋า เลือกได้ถ้าจำได้') : null,
      walletChips(f.wallet, (n) => set({ wallet: n, walletTouched: true }, true, { wallet: n, wgroup: 'main' }), null, 'main')));
  }
  if (f.category === RENT_CATEGORY) {
    body.push(h('div', { class: 'field' }, h('label', { for: 'rent-month', class: 'lbl' }, 'เป็นค่าห้องของเดือน'),
      h('input', { class: 'input', id: 'rent-month', type: 'month', value: f.rentForMonth, onchange: (e) => { f.rentForMonth = e.target.value; } })));
  }
  // โน้ต: แนะนำจากโน้ตที่เคยจดในหมวดเดียวกัน (ของแอพเอง แทนประวัติของเบราว์เซอร์ จึงปิด autocomplete)
  const sugBox = h('div', { class: 'note-sugs chips scroll', role: 'group', 'aria-label': 'โน้ตที่เคยจด' });
  const noteIn = h('input', { class: 'input', id: 'note', type: 'text', maxlength: '120', enterkeyhint: 'done', autocomplete: 'off',
    placeholder: 'เช่น ข้าวมันไก่ หน้ามอ', value: f.note, oninput: (e) => {
      f.note = e.target.value; f.noteBy = 'user'; f.guessKey = null;
      noteToCategory(f);   // เดาหมวดจากโน้ต (ไม่วาดแผ่นจดใหม่ คีย์บอร์ดจะได้ไม่หุบ)
      fillNoteSugs(sugBox, f, noteIn);
    } });
  fillNoteSugs(sugBox, f, noteIn);
  // โน้ตที่แอพเดาไว้: แตะแล้วพิมพ์ทับได้เลย (ไม่ต่อท้าย)
  noteIn.addEventListener('focus', () => { if (f.noteBy === 'guess') try { noteIn.select(); } catch (e) { /* ignore */ } });
  noteIn.addEventListener('beforeinput', (e) => { if (f.noteBy === 'guess' && /^insert/.test(e.inputType)) noteIn.value = ''; });
  const canKeep = !f.editId && f.type !== 'Transfer' && f.category.trim();
  body.push(h('div', { class: 'field' }, h('label', { for: 'note', class: 'lbl' }, 'โน้ต (ไม่ใส่ก็ได้)'), noteIn,
    h('p', { class: 'note-cat', id: 'note-cat', hidden: f.catBy !== 'note' }, f.catBy === 'note' ? noteCatText(f) : ''), sugBox,
    canKeep ? h('button', { type: 'button', class: 'keep-preset', onclick: () => keepAsPreset(f) }, uiIcon('plus', 14), 'เก็บเป็นปุ่มจดเร็ว') : null));

  // ตัวเลือกเสริม: เป็นปุ่มเปิด/ปิด แทนลิงก์ยาว ๆ
  if (f.type !== 'Transfer') {
    const opt = (key, label, on, patch, panelSel) => h('button', { type: 'button', class: 'chip opt', 'aria-pressed': String(!!on),
      onclick: () => set(patch, true, !on && panelSel ? { panel: panelSel } : null) }, label);
    const subOn = !!(f.showSub || f.subCategory);
    const opts = [opt('sub', 'หมวดย่อย', subOn, { showSub: !subOn }, '#box-sub')];
    if (f.type === 'Expense') {
      opts.push(opt('split', 'หารกับเพื่อน', f.split, { split: !f.split, myShare: !f.split && !f.myShare ? String(Math.round(Number(f.amount || 0) / 2 * 100) / 100) : f.myShare }, '#box-split'));
      if (!f.editId) opts.push(opt('topup', 'เงินไม่พอ ดึงจากกระเป๋าอื่น', f.topup, { topup: !f.topup }, '#box-topup'));
    }
    body.push(section('ตัวเลือกเสริม', h('div', { class: 'chips' }, opts)));
    if (subOn) {
      const subs = (S.boot.subCategories || []).filter((s) => s.type === f.type && s.category === f.category).map((s) => s.subCategory);
      body.push(h('div', { class: 'field sub-box', id: 'box-sub' }, h('label', { for: 'sub', class: 'lbl' }, 'หมวดย่อย'),
        subs.length ? h('div', { class: 'chips' }, subs.map((s) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(s === f.subCategory), onclick: () => set({ subCategory: s === f.subCategory ? '' : s }) }, s))) : null,
        h('input', { class: 'input', id: 'sub', type: 'text', maxlength: '50', placeholder: 'หรือพิมพ์เอง', value: f.subCategory, oninput: (e) => { f.subCategory = e.target.value; } })));
    }
    if (f.type === 'Expense' && f.split) {
      const amt = Number(f.amount || 0);
      body.push(h('div', { class: 'field sub-box', id: 'box-split' }, h('label', { for: 'share', class: 'lbl' }, 'ส่วนของฉัน (บาท)'),
        amt > 0 ? h('div', { class: 'chips' }, [2, 3, 4].map((n) => {
          const v = String(Math.round(amt / n * 100) / 100);
          return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(f.myShare === v), onclick: () => set({ myShare: v }) }, `หาร ${n} = ${money(v)}`);
        })) : null,
        h('input', { class: 'input num', id: 'share', type: 'number', inputmode: 'decimal', step: '0.01', value: f.myShare, oninput: (e) => { f.myShare = e.target.value; } }),
        h('p', { class: 'hint' }, 'ยอดในกระเป๋าลดตามจำนวนเงินเต็ม ส่วนสรุปรายจ่ายนับแค่ส่วนของฉัน')));
    }
    if (f.type === 'Expense' && f.topup && !f.editId) {
      body.push(h('div', { class: 'field sub-box', id: 'box-topup' }, h('span', { class: 'lbl' }, 'ดึงเงินมาจาก'), walletChips(f.topupFrom, (n) => set({ topupFrom: n }, true, { wallet: n, wgroup: 'topup' }), f.wallet, 'topup'),
        h('label', { for: 'topup', class: 'lbl' }, 'ยอดที่ถูกเติม (บาท)'),
        h('input', { class: 'input num', id: 'topup', type: 'number', inputmode: 'decimal', step: '0.01', value: f.topupAmount, oninput: (e) => { f.topupAmount = e.target.value; } }),
        h('p', { class: 'hint' }, `บันทึกเป็น 2 รายการ: โอนย้าย ${f.topupFrom || '...'} ไป ${f.wallet || '...'} และรายจ่ายจาก ${f.wallet || '...'}`)));
    }
  }
  if (f.editId) body.push(h('button', { type: 'button', class: 'btn danger', onclick: deleteEntry }, 'ลบรายการนี้'));

  body.forEach((el, i) => { if (el && el.style) el.style.setProperty('--si', Math.min(i, 6)); });

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
  const keypad = h('div', { class: 'keypad' + (f.editId ? '' : ' has-more') },
    keys.map((k) => h('button', { type: 'button', 'aria-label': k === 'del' ? 'ลบตัวเลข' : null, onclick: () => keyPress(k) }, k === 'del' ? uiIcon('backspace', 21) : k)),
    f.editId ? null : h('button', { type: 'button', class: 'save-more', id: 'entry-save-more', onclick: () => submitEntry({ keepOpen: true }) }, '+ จดต่อ'),
    h('button', { type: 'button', class: 'save', id: 'entry-save', onclick: () => submitEntry() }, 'บันทึก'));

  const btnClose = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ปิด', onclick: () => closeSheet({ burst: true }) }, uiIcon('close', 20));
  const ctx = sheetCtx(f);
  const sheet = $('#sheet');
  sheet.dataset.type = f.type;
  sheet.classList.remove('typing');
  sheet.replaceChildren(
    h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'sheet-head' }, btnClose, seg),
    h('div', { id: 'amount-display', class: 'amount-display num', 'aria-live': 'polite' }),
    h('div', { class: 'sheet-ctx' }, ctx),
    h('div', { class: 'sheet-scroll' }, body),
    keypad);
  updateAmount(fx.preset ? 'preset' : false);

  // Micro-interactions เฉพาะจุดที่เพิ่งแตะ (ไม่เล่นซ้ำทั้งแผ่นจด)
  if (!reduceMotion()) {
    if (fx.type) springEl($('#amount-display'), [{ transform: 'scale(.94)' }, { transform: 'scale(1.03)', offset: 0.5 }, { transform: 'scale(1)' }], 260);
    if (fx.preset) {
      const st = [...sheet.querySelectorAll('.stamp')].find((b) => b.dataset.preset === fx.preset);
      springEl(st, [{ transform: 'scale(.91) rotate(-2deg)' }, { transform: 'scale(1.05) rotate(.8deg)', offset: 0.52 }, { transform: 'scale(1)' }], 280);
    }
    if (fx.cat) {
      const cp = [...sheet.querySelectorAll('.cat-pill')].find((b) => b.dataset.cat === fx.cat);
      springEl(cp, [{ transform: 'scale(.9)' }, { transform: 'scale(1.05)', offset: 0.52 }, { transform: 'scale(1)' }], 260, 'cubic-bezier(.28, 1.28, .52, 1)');
      springEl(cp && cp.querySelector('.ci-s'), [{ transform: 'rotate(-16deg) scale(.82)' }, { transform: 'rotate(6deg) scale(1.2)', offset: 0.5 }, { transform: 'rotate(0) scale(1)' }], 320);
    }
    if (fx.wallet) {
      const scope = sheet.querySelector(`[data-wgroup="${fx.wgroup || 'main'}"]`) || sheet;
      const wc = [...scope.querySelectorAll('.chip')].find((b) => b.dataset.wallet === fx.wallet);
      springEl(wc, [{ transform: 'scale(.88)' }, { transform: 'scale(1.06)', offset: 0.52 }, { transform: 'scale(1)' }], 260, 'cubic-bezier(.28, 1.28, .52, 1)');
    }
    if (fx.panel) {
      const pnl = sheet.querySelector(fx.panel);
      springEl(pnl, [{ opacity: 0, transform: 'translate3d(0, -10px, 0) scale(.97)' }, { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }], 250);
    }
    if (fx.moreCats) {
      [...sheet.querySelectorAll('.cat-flow .cat-pill')].slice(fx.moreCats).forEach((el, i) => {
        if (el.animate) el.animate(
          [{ opacity: 0, transform: 'translate3d(0, 8px, 0) scale(.92)' }, { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }],
          { duration: 220, delay: Math.min(i, 8) * 18, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }
        );
      });
    }
    if (fx.day) {
      const dc = sheet.querySelector('.day-chip[aria-pressed="true"]');
      springEl(dc, [{ transform: 'scale(.9)' }, { transform: 'scale(1.05)', offset: 0.5 }, { transform: 'scale(1)' }], 240);
    }
  }
}

// ตอนพิมพ์ข้อความ (โน้ต ฯลฯ) ซ่อนแป้นตัวเลข จะได้ไม่เบียดกับคีย์บอร์ดมือถือ
$('#sheet').addEventListener('focusin', (e) => {
  if (e.target.matches('input[type="text"], input[type="number"]')) $('#sheet').classList.add('typing');
});
$('#sheet').addEventListener('focusout', () => {
  setTimeout(() => { if (!$('#sheet').contains(document.activeElement) || !document.activeElement.matches('input')) $('#sheet').classList.remove('typing'); }, 50);
});

// ------------------------------------------------------------ gestures (รวมเฟรมด้วย rAF ลื่นเท่ากันทุก 60/90/120Hz)
// ตอบสนองการแตะทันทีในเฟรมแรก (ไม่ต้องรอดีเลย์ :active ของเบราว์เซอร์มือถือในกรอบ scroll)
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

// ดึงลงเพื่อรีเฟรช (ผูกกับ vsync ผ่าน rAF)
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
  const cancelPull = () => {
    if (y0 === null) return;
    y0 = null; dist = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    reset();
  };
  window.addEventListener('touchend', () => {
    if (y0 === null) return;
    y0 = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (dist >= TH) {
      ind.classList.add('back', 'loading');
      ind.style.transform = `translate3d(-50%, ${TH * 0.78}px, 0)`;
      syncNow(false).finally(() => { ind.classList.remove('loading'); reset(); });
    } else reset();
    dist = 0;
  }, { passive: true });
  window.addEventListener('touchcancel', cancelPull, { passive: true });
})();

// ลากส่วนหัวแผ่นจดลงเพื่อปิด + ดึงฉากหลังกลับมาตามนิ้วแบบ iOS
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
    // เปิดจากหลุมดำ (.grow): ปิดการลากลง (ใช้ปุ่ม X หรือย้อนกลับมือถือเพื่อให้ดูดกลับเข้าหลุมดำทุกครั้ง) ส่วนแก้รายการเก่ายังลากลงได้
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
    if (dy > 2) { s.classList.add('dragging'); clearTimeout(coverTimer); document.body.classList.remove('sheet-covered'); }   // ลากลงจะเห็นหน้าข้างหลัง
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const cancelDrag = () => {
    if (y0 === null) return;
    y0 = null; dy = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    m.style.transition = ''; m.style.transform = ''; m.style.opacity = '';
    s.classList.remove('dragging', 'snap-back');
    s.style.transform = '';
    if (sheetOpen()) setCover(true);
  };
  s.addEventListener('touchend', () => {
    if (y0 === null) return;
    y0 = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    m.style.transition = '';
    const dt = Math.max(1, performance.now() - t0);
    const vel = dy / dt;
    if (dy > 88 || (dy > 32 && vel > 0.65)) closeSheet();
    else if (dy > 0) {
      s.classList.remove('dragging');
      s.classList.add('snap-back');
      s.style.transform = '';
      m.style.transform = ''; m.style.opacity = '';
      setTimeout(() => s.classList.remove('snap-back'), 290);
      setCover(true);   // เด้งกลับที่เดิม = คลุมเต็มจออีกครั้ง
    }
    dy = 0;
  }, { passive: true });
  s.addEventListener('touchcancel', cancelDrag, { passive: true });
})();

// ปัดซ้าย/ขวาที่หน้ารายการ = ขยับตามนิ้วแล้วเปลี่ยนเดือน
(function swipeMonths() {
  const v = $('#v-list');
  let x0 = null, y0 = 0, dx = 0, locked = 0, raf = 0;
  const paint = () => {
    raf = 0;
    const box = $('#list-results');
    if (box && locked === 1) box.style.transform = `translate3d(${(dx * 0.24).toFixed(1)}px, 0, 0)`;
  };
  v.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1 && !e.target.closest('input')) {
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = 0;
      const box = $('#list-results');
      if (box) box.style.transition = 'none';
    }
  }, { passive: true });
  v.addEventListener('touchmove', (e) => {
    if (x0 === null || reduceMotion()) return;
    dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (!locked) locked = Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3 ? 1 : (Math.abs(dy) > 12 ? -1 : 0);
    if (locked === 1 && !raf) raf = requestAnimationFrame(paint);
  }, { passive: true });
  const cancelSwipe = () => {
    if (x0 === null) return;
    x0 = null; dx = 0; locked = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    const box = $('#list-results');
    if (box) { box.style.transition = ''; box.style.transform = ''; }
  };
  v.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    const t = e.changedTouches[0];
    const fx = t.clientX - x0, fy = t.clientY - y0;
    x0 = null;
    const box = $('#list-results');
    if (Math.abs(fx) > 68 && Math.abs(fy) < 48) {
      if (box) { box.style.transition = ''; box.style.transform = ''; }
      moveMonth(fx < 0 ? 1 : -1);
    } else if (box && locked === 1) {
      box.style.transition = 'transform .24s cubic-bezier(.22, 1, .36, 1)';
      box.style.transform = '';
    }
    locked = 0; dx = 0;
  }, { passive: true });
  v.addEventListener('touchcancel', cancelSwipe, { passive: true });
})();

// เลื่อนลงแล้วซ่อนปุ่มจด / หัวแอพมีเงาเมื่อเลื่อน / หมุนดาวรอบดวงอาทิตย์ + หลุมดำไปข้างหน้าทิศทางเดียวตลอด (ทั้งเลื่อนลงและเลื่อนขึ้น)
(function scrollChrome() {
  let lastY = window.scrollY, lastView = S.view, ticking = false, bhDist = 0;
  const bh = {
    ring: $('#btn-add .bh-ring'),
    lens: $('#btn-add .bh-lensing'),
    sw: [...document.querySelectorAll('#btn-add .bh-swirl')],
    infA: $('#btn-add .bh-infall.a'),
    infB: $('#btn-add .bh-infall.b'),
    reflex: $('#tabs .dock-reflex'),
    wRing: $('.o-wallets .bh-ring'),
    wLens: $('.o-wallets .bh-lensing'),
    wSw: [...document.querySelectorAll('.o-wallets .bh-swirl')]
  };
  const setInfall = (el, p, initB) => {
    if (!el) return;
    const rot = (130 * p).toFixed(1);
    const sc = (1.28 + (0.34 - 1.28) * p).toFixed(3);
    let op = initB ? 0.52 : 0;
    if (!initB) {
      if (p < 0.2) op = (p / 0.2) * 0.82;
      else if (p <= 0.8) op = 0.82 + (0.68 - 0.82) * ((p - 0.2) / 0.6);
      else op = 0.68 * (1 - (p - 0.8) / 0.2);
    }
    el.style.transform = `rotate(${rot}deg) scale(${sc})`;
    el.style.opacity = op.toFixed(3);
  };
  const applyBhScroll = () => {
    if (reduceMotion() || HAS_SCROLL_TL) return;
    const d = bhDist;
    const rDeg = (d * 0.75).toFixed(2) + 'deg';        // 1 รอบ/480px ตามเข็ม
    const lDeg = (-d * 0.338).toFixed(2) + 'deg';      // 1 รอบ/1066px ทวนเข็ม
    const swTf = `rotate(${(-d * 0.5625).toFixed(2)}deg)`;   // จานมวลสาร 3D ไหลทางเดียวตลอด
    if (bh.ring) bh.ring.style.rotate = rDeg;
    if (bh.lens) bh.lens.style.rotate = lDeg;
    for (const s of bh.sw) s.style.transform = swTf;
    const pA = (d % 320) / 320, pB = ((d + 160) % 320) / 320;
    setInfall(bh.infA, pA, false);
    setInfall(bh.infB, pB, d === 0);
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
  if (!HAS_SCROLL_TL) applyBhScroll();
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      if (dock) {
        if (y > lastY + 6 && y > 120) dock.classList.add('mini');
        else if (y < lastY - 6 || y < 40) dock.classList.remove('mini');
      }
      if (top) top.classList.toggle('scrolled', y > 4);
      if (!HAS_SCROLL_TL && S.view === lastView && !sheetOpen() && !reduceMotion()) {
        const dy = Math.abs(y - lastY);
        if (dy > 0) {
          const step = Math.min(dy, 120);
          bhDist += step;
          applyBhScroll();
          if (S.view === 'home' && (y < 680 || lastY < 680)) {
            orbitDist += step;
            applyOrbitAngles();
          }
        }
      }
      lastY = y; lastView = S.view; ticking = false;
    });
  }, { passive: true });
})();

// ------------------------------------------------------------ boot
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
meteorWelcome(new Date());   // ดาวตกต้อนรับตอนเปิดแอพ (คืนฝนดาวตกมี 3 ดวง)
dayFlyWelcome();             // ตัวประจำวันบินผ่าน (days.js)
$('#btn-add').addEventListener('pointerdown', () => bhReflex('tap'));
$('#btn-add').addEventListener('click', () => { buzz(8); openWithBurst(); });
// ปุ่ม/ท่าย้อนกลับของมือถือ: ถ้าแผ่นจดเปิดอยู่ ให้ปิดแผ่นจดกลับเข้าหลุมดำ (ไม่ออกจากแอพ)
if (history.state && history.state.ttmSheet) { try { history.replaceState(null, ''); } catch (e) { /* ignore */ } }
window.addEventListener('popstate', () => {
  S.popPending = false;
  if (S.ignorePop) {
    clearTimeout(ignorePopTimer); S.ignorePop = false;
    if (sheetOpen() && !S.closeWatcher) { try { history.pushState({ ttmSheet: 1 }, ''); } catch (e) { /* ignore */ } }
    return;
  }
  if (sheetOpen()) closeSheet({ burst: true, fromPop: true });
});

// กด + : ลายกิโยเช่มีศูนย์กลางที่ปุ่ม + ขยายออก และหน้าจดค่อย ๆ เผยออกมาภายในวงพร้อมกัน
// หน้าจดเผยผ่านช่องวงกลม (clip-path) ส่วนลายขยายตามขอบวงด้วยสูตรเดียวกัน ขอบลายจึงวิ่งไปพร้อมขอบที่เผย
let bursting = false;
// ปฏิกิริยาแรงโน้มถ่วงของหลุมดำ (Einstein Reflex): วงคลื่นหดเข้าแกน + ออร่าวาบ + แสงสะท้อนขอบขวาบาร์เมนูวาบรับ
// kind: 'tap' (แตะหลุมดำโดยตรง: แรงกว่า + ดึงขอบบาร์เมนูสะดุ้งเข้าหา 2.5px) | 'soft' (สลับแท็บ/ปิดแผ่นจด: นุ่มนวล)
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
        { transform: 'translate3d(2.5px, 0, 0) scale(1.012, .988)', offset: 0.42 },
        { transform: 'none' }
      ], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
  }
}

// ============================================================ ปุ่มจดเร็ว
// เก็บในแท็บ Presets ของ Sheet (ลำดับแถว = ลำดับปุ่ม) แก้ทั้งชุดผ่าน api('savePresets')
// แก้แล้วเห็นทันที (S.presetsLocal ซ้อนบนข้อมูล server จนกว่า bootstrap รอบถัดไปจะมีชุดเดียวกัน)
const normPreset = (p) => {
  const n = Number(p.amount);
  return { label: String(p.label || '').trim(), type: p.type || 'Expense', category: String(p.category || '').trim(),
    subCategory: String(p.subCategory || '').trim(), amount: Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null, wallet: String(p.wallet || '').trim() };
};
const samePresets = (a, b) => JSON.stringify((a || []).map(normPreset)) === JSON.stringify((b || []).map(normPreset));
const presetList = () => (S.boot && S.boot.presets) || [];
const presetIcon = (p) => catIconKey(p.label) || catIconKey(p.category);   // ดูชื่อปุ่มก่อน ("น้ำ" ในหมวดอาหาร = แก้ว)
// กรอกแผ่นจดจากปุ่มจดเร็ว (target = S.form หรือ patch, f = ฟอร์มเดิมไว้เลือกกระเป๋า)
function applyPreset(target, p, f) {
  f = f || target;
  const wallet = p.wallet && walletNames().includes(p.wallet) ? p.wallet : (f.walletTouched ? f.wallet : walletForCategory(p.category, f.wallet || defaultWallet()));
  Object.assign(target, { type: p.type, category: p.category, subCategory: p.subCategory || '', note: p.label, customCat: false,
    amount: p.amount ? String(p.amount) : (f.amount || ''), wallet });
}
let presetSaveLoop = null, presetSaveNext = null, presetSaveRollback = null;
function savePresetList(list, okMsg) {
  if (!presetSaveLoop) presetSaveRollback = S.presetsLocal;
  const next = list.map(normPreset);
  S.presetsLocal = next;
  presetSaveNext = { next, okMsg };
  render({ bg: true });
  if (S.sheetMode === 'presets') renderPresetManager();
  if (presetSaveLoop) return presetSaveLoop;
  presetSaveLoop = (async () => {
    let ok = true;
    S.presetsSaving = 1;
    try {
      while (presetSaveNext) {
        const cur = presetSaveNext;
        presetSaveNext = null;
        try {
          const r = await api('savePresets', { presets: cur.next });
          const saved = r && Array.isArray(r.presets) ? r.presets.map(normPreset) : cur.next;
          presetSaveRollback = saved;
          if (S.server) { S.server = { ...S.server, presets: saved }; LS.set('ttm_boot', S.server); }
          if (!presetSaveNext) {
            S.presetsLocal = null;
            render({ bg: true });
            if (S.sheetMode === 'presets') renderPresetManager();
            if (cur.okMsg && S.sheetMode !== 'presets') toast(cur.okMsg);
          }
          ok = true;
        } catch (e) {
          ok = false;
          if (!presetSaveNext) {
            S.presetsLocal = presetSaveRollback;
            toast(/unknown action/.test(e.message) ? 'ต้องอัปเดต backend (Code.gs) ก่อน ถึงจะแก้ปุ่มจดเร็วได้' : 'บันทึกปุ่มจดเร็วไม่ได้: ' + e.message);
            render({ bg: true });
            if (S.sheetMode === 'presets') renderPresetManager();
          }
        }
      }
    } finally {
      S.presetsSaving = 0;
      presetSaveLoop = null;
    }
    return ok;
  })();
  return presetSaveLoop;
}
// ในแผ่นจด: เก็บรายการที่กำลังจดเป็นปุ่มจดเร็ว (ชื่อซ้ำ + ประเภทเดียวกัน = แทนที่ปุ่มเดิม)
function keepAsPreset(f) {
  const p = normPreset({ label: f.note.trim() || f.category, type: f.type, category: f.category, subCategory: f.subCategory, amount: f.amount, wallet: '' });
  if (presetList().length >= 40 && !presetList().some((x) => x.label === p.label && x.type === p.type)) { toast('ปุ่มจดเร็วได้สูงสุด 40 ปุ่ม'); return; }
  buzz(8);
  const list = presetList().filter((x) => !(x.label === p.label && x.type === p.type)).concat([p]);
  savePresetList(list, `เพิ่ม "${p.label}" เป็นปุ่มจดเร็วแล้ว`);
}
// โน้ตที่เคยจด: จากรายการล่าสุด + เดือนที่โหลดไว้แล้ว นับว่าจดบ่อยแค่ไหน (หมวดเดียวกันมาก่อน) จำยอดล่าสุดไว้ด้วย
function noteSuggestions(f) {
  const seen = new Map();
  const seenIds = new Set();
  const add = (t) => {
    if (!t || t.type !== f.type || !t.note) return;
    if (t.id) { if (seenIds.has(t.id)) return; seenIds.add(t.id); }
    const n = String(t.note).trim();
    if (!n || /^เติมเงินเพื่อจ่าย/.test(n)) return;
    const k = n.toLowerCase();
    const e = seen.get(k) || { note: n, n: 0, same: 0, amount: Number(t.amount) || 0, at: t.dateTime || '' };
    e.n++; if (t.category === f.category) e.same++;
    if ((t.dateTime || '') >= e.at) { e.at = t.dateTime || ''; e.amount = Number(t.amount) || e.amount; }
    seen.set(k, e);
  };
  ((S.boot && S.boot.recent) || []).forEach(add);
  Object.keys(S.lists || {}).forEach((m) => (deriveListFor(m).items || []).forEach(add));
  const q = gsWords(f.note);
  const qn = q.join('');
  for (const e of seen.values()) e.m = q.length ? gsMatch(q, gsNorm(e.note)) : 0;
  return [...seen.values()]
    // ยังไม่พิมพ์ = เฉพาะหมวดนี้, พิมพ์แล้ว = ค้นทุกหมวด สะกดผิดนิดหน่อยก็เจอ (ตรงเป๊ะขึ้นก่อน แล้วหมวดนี้)
    .filter((e) => (!f.category || e.same > 0 || q.length) && (!q.length || (e.m >= 0 && gsNorm(e.note) !== qn)))
    .sort((a, b) => (a.m - b.m) || (b.same - a.same) || (b.n - a.n) || (b.at > a.at ? 1 : -1))
    .slice(0, 6);
}
function fillNoteSugs(box, f, input) {
  const list = noteSuggestions(f);
  box.hidden = !list.length;
  box.replaceChildren(...list.map((e) => h('button', { type: 'button', class: 'chip note-sug', onclick: () => {
    buzz(5);
    f.note = e.note; input.value = e.note; f.noteBy = 'sug'; f.guessKey = null;
    noteToCategory(f);
    if (!f.amount && e.amount > 0) { f.amount = String(e.amount); f.amountGuess = null; updateAmount('preset'); }   // ยังไม่ได้ใส่ยอด: ใช้ยอดครั้งล่าสุด
    fillNoteSugs(box, f, input);
  } }, e.note, e.amount > 0 ? h('span', { class: 'num' }, '฿' + money(e.amount)) : null)));
}
// แถวจดเร็วบนหน้าภาพรวม: กดแล้วแผ่นจดเลื่อนขึ้นพร้อมกรอกให้แล้ว แก้ยอดได้ก่อนบันทึก
function quickRow() {
  const list = presetList().filter((p) => p.type !== 'Transfer');
  const chips = list.map((p) => {
    const pk = presetIcon(p);
    const b = h('button', { type: 'button', class: 'stamp qk' + (p.type === 'Income' ? ' inc' : ''), onclick: () => {
      buzz(6);
      openEntry(null, { preset: p, plain: true });   // เลื่อนขึ้นเบา ๆ (ท่าดำดิ่งเข้าหลุมดำเป็นของปุ่มหลุมดำเท่านั้น)
    } },
      pk ? h('span', { class: 'st-ic', 'aria-hidden': 'true' }, svgIcon(pk, 15)) : null,
      h('span', { class: 'st-txt' }, h('b', null, p.label), h('span', { class: 'num' }, p.amount ? (p.type === 'Income' ? '+฿' : '฿') + money(p.amount) : p.category)));
    return b;
  });
  chips.push(h('button', { type: 'button', class: 'stamp qk add', onclick: () => { buzz(5); openPresetManager(list.length ? null : 'new'); } },
    h('span', { class: 'st-ic', 'aria-hidden': 'true' }, uiIcon('plus', 15)), h('span', { class: 'st-txt' }, h('b', null, list.length ? 'แก้ไข' : 'เพิ่มปุ่มจดเร็ว'))));
  return h('section', { class: 'quick' },
    h('div', { class: 'sec-head' }, h('h2', null, 'จดเร็ว'), list.length ? h('span', { class: 'quick-hint' }, 'แตะเพื่อจด แก้ยอดได้ก่อนบันทึก') : null),
    h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'จดเร็ว' }, chips));
}

// ---------- หน้าจัดการปุ่มจดเร็ว (ใช้แผ่นเดียวกับแผ่นจด) ----------
const PM_TYPES = [['Expense', 'รายจ่าย'], ['Income', 'รายรับ']];
function openPresetManager(start) {
  if (!S.boot) return;
  S.pm = { edit: start === 'new' ? -1 : null, form: start === 'new' ? blankPresetForm() : null, confirmDel: null };
  S.sheetMode = 'presets';
  const s = $('#sheet');
  if (sheetOpen()) { renderPresetManager(); s.querySelector('.sheet-scroll').scrollTop = 0; return; }   // จากแผ่นจด: เปลี่ยนเนื้อหาในแผ่นเดิม
  showSheet();
  renderPresetManager();
}
const blankPresetForm = () => ({ label: '', type: 'Expense', category: '', amount: '', wallet: '' });
function renderPresetManager() {
  const s = $('#sheet');
  const pm = S.pm;
  const list = presetList();
  const y = s.querySelector('.sheet-scroll') ? s.querySelector('.sheet-scroll').scrollTop : 0;
  const head = h('div', { class: 'sheet-head pm-head' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ปิด', onclick: () => closeSheet({ burst: true }) }, uiIcon('close', 20)),
    h('h2', { class: 'pm-title' }, 'ปุ่มจดเร็ว'),
    h('span', { class: 'pm-count num' }, `${list.length}/40`));
  const body = [];
  if (pm.form) body.push(presetForm(pm, list));
  body.push(h('p', { class: 'hint pm-hint' }, list.length > 1 ? 'ลากที่ ⋮⋮ เพื่อเรียงลำดับ ปุ่มแรก ๆ จะขึ้นก่อนในหน้าภาพรวมและหน้าจด' : 'ปุ่มจดเร็วจะขึ้นในหน้าภาพรวมและหน้าจด แตะแล้วกรอกให้ แก้ยอดได้ก่อนบันทึก'));
  const ul = h('ul', { class: 'pm-list', 'aria-label': 'ปุ่มจดเร็ว' }, list.map((p, i) => presetRow(p, i, list)));
  body.push(ul);
  if (!pm.form && list.length < 40) body.push(h('button', { type: 'button', class: 'btn ghost pm-add', onclick: () => { buzz(5); pm.edit = -1; pm.form = blankPresetForm(); renderPresetManager(); focusPresetLabel(); } }, uiIcon('plus', 16), 'เพิ่มปุ่มจดเร็ว'));
  s.dataset.type = 'Expense';
  s.classList.remove('typing');
  s.replaceChildren(h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }), head, h('div', { class: 'sheet-scroll pm-scroll' }, body));
  s.querySelector('.sheet-scroll').scrollTop = y;
}
const focusPresetLabel = () => setTimeout(() => { const el = $('#pm-label'); if (el) el.focus(); }, 30);
function presetRow(p, i, list) {
  const pm = S.pm;
  const pk = presetIcon(p);
  const wl = p.wallet ? ' · ' + p.wallet : '';
  const meta = (p.amount ? (p.type === 'Income' ? '+฿' : '฿') + money(p.amount) + ' · ' : '') + p.category + wl;
  const del = h('button', { type: 'button', class: 'pm-del' + (pm.confirmDel === i ? ' confirm' : ''), 'aria-label': 'ลบปุ่ม ' + p.label, onclick: () => {
    buzz(6);
    if (pm.confirmDel !== i) { pm.confirmDel = i; renderPresetManager(); return; }
    pm.confirmDel = null;
    const row = del.closest('.pm-row');
    const done = () => savePresetList(list.filter((_, j) => j !== i), `ลบ "${p.label}" แล้ว`);
    if (row && row.animate && !reduceMotion()) row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(-24px, 0, 0)' }], { duration: 180, easing: 'cubic-bezier(.3, 0, 1, 1)', fill: 'forwards' }).onfinish = done;
    else done();
  } }, pm.confirmDel === i ? 'ลบ?' : uiIcon('trash', 18));
  const handle = h('button', { type: 'button', class: 'pm-handle', 'aria-label': `ย้าย ${p.label} (ปุ่มลูกศรขึ้น/ลง)` }, h('span', { 'aria-hidden': 'true' }, '⋮⋮'));
  handle.addEventListener('pointerdown', (e) => pmDragStart(e, handle, i));
  handle.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!d || i + d < 0 || i + d >= list.length) return;
    e.preventDefault();
    const next = list.slice(); const [m] = next.splice(i, 1); next.splice(i + d, 0, m);
    savePresetList(next).then(() => { const hs = document.querySelectorAll('.pm-handle'); if (hs[i + d]) hs[i + d].focus(); });
  });
  return h('li', { class: 'pm-row' + (p.type === 'Income' ? ' inc' : ''), 'data-i': i },
    handle,
    h('span', { class: 'pm-ic', 'aria-hidden': 'true' }, pk ? svgIcon(pk, 17) : catInitial(p.category)),
    h('div', { class: 'pm-txt' }, h('b', null, p.label), h('span', { class: 'num' }, meta)),
    h('button', { type: 'button', class: 'pm-edit', 'aria-label': 'แก้ปุ่ม ' + p.label, onclick: () => {
      buzz(5); pm.edit = i; pm.confirmDel = null;
      pm.form = { label: p.label, type: p.type, category: p.category, amount: p.amount ? String(p.amount) : '', wallet: p.wallet || '', subCategory: p.subCategory || '' };
      renderPresetManager(); focusPresetLabel();
    } }, uiIcon('edit', 17)),
    del);
}
function presetForm(pm, list) {
  const f = pm.form;
  const field = (label, el) => h('label', { class: 'pm-field' }, h('span', { class: 'lbl' }, label), el);
  const cats = [...new Set([f.category, ...categoriesFor(f.type)].filter(Boolean))];
  const typeSeg = h('div', { class: 'pm-seg', role: 'group', 'aria-label': 'ประเภท' }, PM_TYPES.map(([t, th]) => h('button', {
    type: 'button', 'aria-pressed': String(f.type === t), onclick: () => { f.type = t; if (!categoriesFor(t).includes(f.category)) f.category = ''; renderPresetManager(); }
  }, th)));
  const err = h('p', { class: 'err pm-err', role: 'alert', hidden: true });
  const save = () => {
    const p = normPreset({ ...f });
    const n = Number(f.amount);
    const bad = !p.label ? 'ใส่ชื่อปุ่มก่อน' : !p.category ? 'เลือกหมวดก่อน' : (f.amount && (!Number.isFinite(n) || !(n > 0) || n >= 1e9)) ? 'จำนวนเงินไม่ถูกต้อง' : '';
    if (bad) { err.textContent = bad; err.hidden = false; return; }
    const next = list.slice();
    if (pm.edit >= 0) next[pm.edit] = p; else next.push(p);
    pm.form = null; pm.edit = null;
    buzz(8);
    savePresetList(next, `บันทึก "${p.label}" แล้ว`);
  };
  return h('div', { class: 'pm-form card' },
    h('h3', null, pm.edit >= 0 ? 'แก้ปุ่มจดเร็ว' : 'ปุ่มจดเร็วใหม่'),
    field('ชื่อปุ่ม (จะใส่เป็นโน้ตให้ด้วย)', h('input', { class: 'input', id: 'pm-label', type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'เช่น ข้าวมันไก่, วิน', value: f.label, oninput: (e) => { f.label = e.target.value; } })),
    typeSeg,
    field('หมวด', h('select', { class: 'input', onchange: (e) => { f.category = e.target.value; } },
      h('option', { value: '' }, '— เลือกหมวด —'), cats.map((c) => h('option', { value: c, selected: c === f.category ? '' : null }, c)))),
    h('div', { class: 'pm-two' },
      field('จำนวนเงิน (ไม่ใส่ก็ได้)', h('input', { class: 'input num', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'เช่น 45', value: f.amount, oninput: (e) => { f.amount = e.target.value.replace(/[^0-9.]/g, ''); if (e.target.value !== f.amount) e.target.value = f.amount; } })),
      field('กระเป๋า', h('select', { class: 'input', onchange: (e) => { f.wallet = e.target.value; } },
        h('option', { value: '' }, 'ตามหมวด/ล่าสุด'), walletNames().map((n) => h('option', { value: n, selected: n === f.wallet ? '' : null }, n))))),
    err,
    h('div', { class: 'pm-actions' },
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { pm.form = null; pm.edit = null; renderPresetManager(); } }, 'ยกเลิก'),
      h('button', { type: 'button', class: 'btn', onclick: save }, 'บันทึกปุ่ม')));
}
// ลากเรียงลำดับ: แถวที่ลากลอยขึ้น (ขยาย 3% + เงา) ตามนิ้วตรง ๆ  แถวอื่นเลื่อนหลบ (CSS transition 180ms)  ปล่อยแล้ววางลงช่องใหม่
// อ่านตำแหน่งทุกแถวครั้งเดียวตอนเริ่ม ระหว่างลากเปลี่ยนแค่ transform (ไม่มี layout)
function pmDragStart(e, handle, from) {
  if (e.button > 0) return;
  const ul = handle.closest('.pm-list'), row = handle.closest('.pm-row'), scroller = ul.closest('.sheet-scroll');
  const rows = [...ul.children];
  if (rows.length < 2) return;
  e.preventDefault();
  try { handle.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  const tops = rows.map((r) => r.offsetTop), hgt = rows.map((r) => r.offsetHeight);
  const gap = rows.length > 1 ? tops[1] - tops[0] - hgt[0] : 8;
  const step = hgt[from] + gap;
  const y0 = e.clientY, s0 = scroller.scrollTop, sr = scroller.getBoundingClientRect();
  let to = from, dy = 0, raf = 0, lastY = y0, ended = false;
  row.classList.add('lift'); ul.classList.add('dragging');
  buzz(10);
  const paint = () => {
    raf = 0;
    if (ended || !row.isConnected) { end(); return; }
    dy = lastY - y0 + (scroller.scrollTop - s0);
    row.style.transform = `translate3d(0, ${dy}px, 0) scale(1.03)`;
    const center = tops[from] + hgt[from] / 2 + dy;
    let t = 0, best = Infinity;   // ช่องที่ใกล้ตำแหน่งแถวที่ลากที่สุด
    for (let i = 0; i < rows.length; i++) { const dd = Math.abs(center - (tops[i] + hgt[i] / 2)); if (dd < best) { best = dd; t = i; } }
    if (t !== to) { to = t; buzz(4); }
    rows.forEach((r, i) => {
      if (i === from) return;
      const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
      r.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
    });
    // ใกล้ขอบบน/ล่างของแผ่น: เลื่อนตาม
    if (lastY < sr.top + 48) { scroller.scrollTop -= 8; raf = raf || requestAnimationFrame(paint); }
    else if (lastY > sr.bottom - 48) { scroller.scrollTop += 8; raf = raf || requestAnimationFrame(paint); }
  };
  const move = (ev) => { lastY = ev.clientY; if (!raf) raf = requestAnimationFrame(paint); };
  const end = () => {
    if (ended) return;
    ended = true;
    handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end); handle.removeEventListener('lostpointercapture', end);
    cancelAnimationFrame(raf);
    if (!row.isConnected) return;
    const target = tops[to] - tops[from] + (to > from ? hgt[to] - hgt[from] : 0);
    const finish = () => {
      ul.classList.remove('dragging');
      rows.forEach((r) => { r.style.transform = ''; });
      row.classList.remove('lift');
      if (to !== from) {
        const next = presetList().slice(); const [m] = next.splice(from, 1); next.splice(to, 0, m);
        savePresetList(next);
      }
    };
    if (reduceMotion() || !row.animate) { finish(); return; }
    // วางลง: เลื่อนเข้าช่อง + เด้งนิดเดียว (กระดาษ 3%)
    let done = false;
    const endAnim = () => { if (done) return; done = true; finish(); };
    const anim = row.animate([{ transform: row.style.transform || 'none' }, { transform: `translate3d(0, ${target}px, 0) scale(.99)`, offset: 0.7 }, { transform: `translate3d(0, ${target}px, 0) scale(1)` }],
      { duration: 220, easing: 'cubic-bezier(.2, 0, 0, 1)' });
    anim.onfinish = anim.oncancel = endAnim;
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('lostpointercapture', end);
}

// ปุ่ม + รับกลับตอนปิดแผ่นจด
function fabPop() {
  const fab = $('#btn-add');
  if (fab && fab.animate && !reduceMotion()) fab.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
  bhReflex('soft');
}
// ดาวดวงเล็กพุ่งออกจาก/ถูกดูดเข้าปุ่ม + (ตกแต่งตอนเปิด/ปิดแผ่นจด) dir: 'out' | 'in'
// ดาวละไม่กี่ px ใช้แค่ transform/opacity = การ์ดจอเบา (ห้ามทำของตกแต่งที่ขยายใหญ่เต็มจอ: เคยกระตุกบนมือถือเจ้าของ)
function starBurst(cx, cy, dir) {
  if (reduceMotion() || !document.body.animate) return;
  const N = 9, out = dir === 'out', dur = out ? 820 : 380;
  const W = document.documentElement.clientWidth, H = window.innerHeight;
  const layer = h('div', { class: 'fab-stars', 'aria-hidden': 'true' });
  document.body.append(layer);
  let left = N;
  for (let i = 0; i < N; i++) {
    // ปุ่มอยู่มุมขวาล่าง: พุ่งไปทางซ้าย-บน (มุม 150°-290°) กระจายเท่า ๆ กัน + สุ่มนิดหน่อย ไปจนถึงขอบจอตามทิศของแต่ละดวง
    const ang = (150 + (140 / (N - 1)) * i + (Math.random() - 0.5) * 14) * Math.PI / 180;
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
// กด +: หลุมดำดูดบาร์เมนูด้วยแรงไทดัล (spaghettification) ยืดปลายขวาเข้าแนวระนาบจาน -15° ทีละปุ่ม + ละอองดาววนเข้าแกน + แสงจานวาบ
// ปิดด้วย X/ย้อนกลับ: แผ่นจดกับดาวถูกดูดกลับเข้าหลุม แล้วหลุมพ่นบาร์เมนูคืนพร้อมแรงดีด (spitTabs)
// ทุกชิ้นใช้แค่ transform/opacity (composite-only) = การ์ดจอ Mali-G57 ลื่น
const SWALLOW_MS = 380;
function swallowSparks(tr, cx, cy) {
  if (reduceMotion() || !document.body.animate) return;
  const N = 8;
  const layer = h('div', { class: 'fab-stars', 'aria-hidden': 'true' });
  document.body.append(layer);
  let left = N;
  for (let i = 0; i < N; i++) {
    // สุ่มจุดตามความยาวบาร์เมนู: ตัวใกล้หลุมดำ (ฝั่งขวา) ถูกกระชากก่อน
    const t = i / (N - 1);
    const sx = tr.right - 10 - t * (tr.width - 22) + (Math.random() - 0.5) * 10;
    const sy = tr.top + 10 + Math.random() * (tr.height - 20);
    const dx = cx - sx, dy = cy - sy;
    const size = i % 3 === 0 ? 7 : 4.5 + Math.random() * 2.5;
    const bend = (i % 2 === 0 ? -1 : 1) * (10 + t * 14);   // โค้งเข้าสู่ระนาบจานก่อนพุ่งลงแกน
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const sp = h('i', { class: i % 3 === 0 ? 'spark' : 'dot', style: `left:${sx - size / 2}px;top:${sy - size / 2}px;width:${size}px;height:${size}px` });
    layer.append(sp);
    const a = sp.animate([
      { transform: `translate3d(0, 0, 0) rotate(${ang.toFixed(1)}deg) scale(.6)`, opacity: 0 },
      { transform: `translate3d(${(dx * 0.25).toFixed(1)}px, ${(dy * 0.25 + bend).toFixed(1)}px, 0) rotate(${(ang - 12).toFixed(1)}deg) scale(1.6, .65)`, opacity: 1, offset: 0.34 },
      { transform: `translate3d(${(dx * 0.78).toFixed(1)}px, ${(dy * 0.78 + bend * 0.35).toFixed(1)}px, 0) rotate(${(ang - 20).toFixed(1)}deg) scale(2.5, .42)`, opacity: .95, offset: 0.78 },
      { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${(ang - 26).toFixed(1)}deg) scale(.3)`, opacity: 0 }
    ], { duration: Math.round(SWALLOW_MS * (0.68 + t * 0.28)), delay: Math.round(t * 70), easing: 'cubic-bezier(.55, 0, .92, .38)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => { if (--left === 0) layer.remove(); };
  }
}
function swallowTabs(cx, cy) {
  if (reduceMotion()) return;
  const tabs = $('#tabs');
  if (!tabs || tabs.hidden || !tabs.animate) return;
  const tr = tabs.getBoundingClientRect();
  // ยึดจุดหมุนที่ขอบขวาของบาร์ (ฝั่งติดหลุมดำ) เพื่อให้ปลายขวาถูกดึงยืดเข้าสู่แกนก่อนเหมือนถูกแรงโน้มถ่วงฉีกยืด
  const dx = cx - tr.right, dy = cy - (tr.top + tr.height / 2);
  S.swallowTo = { dx, dy };
  if (S.swallow) { S.swallow.cancel(); S.swallow = null; }
  if (S.swallowKids) { S.swallowKids.forEach((a) => a.cancel()); S.swallowKids = null; }
  tabs.style.transformOrigin = '100% 50%';
  document.body.classList.add('via-fab');   // ไม่ให้ dock เลื่อนลงซ่อนตามปกติ บาร์ถูกกลืนแทน
  S.swallow = tabs.animate([
    { transform: 'translate3d(0, 0, 0) scale(1, 1) skewX(0deg) rotate(0deg)', opacity: 1 },
    { transform: `translate3d(${(dx * 0.34).toFixed(1)}px, ${(dy + 5).toFixed(1)}px, 0) scale(1.10, .80) skewX(-14deg) rotate(-6deg)`, opacity: 1, offset: 0.24 },
    { transform: `translate3d(${(dx * 0.86).toFixed(1)}px, ${(dy - 3).toFixed(1)}px, 0) scale(.62, .24) skewX(-34deg) rotate(-16deg)`, opacity: .92, offset: 0.62 },
    { transform: `translate3d(${(dx * 0.99).toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.14, .05) skewX(-46deg) rotate(-22deg)`, opacity: .55, offset: 0.88 },
    { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(.02, .01) skewX(-52deg) rotate(-25deg)`, opacity: 0 }
  ], { duration: SWALLOW_MS, easing: 'cubic-bezier(.52, .02, .92, .38)', fill: 'forwards' });
  // ปุ่มด้านในถูกดึงเข้าทีละอันจากขวาไปซ้าย (กระเป๋า → รายการ → ภาพรวม) + เม็ดเลือกแท็บยืดตาม
  const kids = [];
  const items = [...tabs.querySelectorAll('.tab')].reverse();
  items.forEach((el, idx) => {
    kids.push(el.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'translate3d(26px, -3px, 0) scale(1.26, .68) skewX(-18deg)', opacity: .75, offset: 0.55 },
      { transform: 'translate3d(52px, -6px, 0) scale(1.45, .35) skewX(-28deg)', opacity: 0 }
    ], { duration: Math.max(180, SWALLOW_MS - idx * 48), delay: idx * 44, easing: 'cubic-bezier(.55, 0, .9, .4)', fill: 'forwards' }));
  });
  const blob = tabs.querySelector('.tab-blob');
  if (blob) {
    kids.push(blob.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'translate3d(18px, 0, 0) scale(1.28, .66) skewX(-18deg)', opacity: .85, offset: 0.5 },
      { transform: 'translate3d(38px, -4px, 0) scale(1.4, .32) skewX(-28deg)', opacity: 0 }
    ], { duration: SWALLOW_MS - 30, easing: 'cubic-bezier(.55, 0, .9, .4)', fill: 'forwards' }));
  }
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
  tabs.style.transformOrigin = '100% 50%';
  const out = tabs.animate([
    { transform: `translate3d(${to.dx.toFixed(1)}px, ${to.dy.toFixed(1)}px, 0) scale(.02, .01) skewX(-48deg) rotate(-22deg)`, opacity: 0 },
    { transform: `translate3d(${(to.dx * 0.42).toFixed(1)}px, ${(to.dy - 3).toFixed(1)}px, 0) scale(.76, .48) skewX(-20deg) rotate(-10deg)`, opacity: 1, offset: 0.30 },
    { transform: 'translate3d(-6px, 0, 0) scale(1.05, .95) skewX(4deg) rotate(1.5deg)', opacity: 1, offset: 0.72 },
    { transform: 'none', opacity: 1 }
  ], { duration: 420, easing: 'cubic-bezier(.18, .88, .28, 1.06)' });
  out.onfinish = out.oncancel = () => { tabs.style.transformOrigin = ''; };
  // ปุ่มด้านในเด้งคืนเรียงจากซ้ายไปขวา
  [...tabs.querySelectorAll('.tab')].forEach((el, idx) => {
    el.animate([
      { transform: 'translate3d(24px, -2px, 0) scale(1.2, .7)', opacity: 0 },
      { transform: 'none', opacity: 1 }
    ], { duration: 300, delay: 70 + idx * 36, easing: 'cubic-bezier(.2, .9, .3, 1.1)', fill: 'backwards' });
  });
  const glow = $('#btn-add .bh-glow');
  if (glow && glow.animate) glow.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.36)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' });
  fabPop();
}
function openWithBurst() {
  if (!S.boot || bursting || sheetOpen()) return;
  const fab = $('#btn-add');
  // ต้องลงทะเบียน CloseWatcher (หรือ history fallback) ทันทีใน click gesture (ก่อน afterPaint)
  armSheetClose();
  if (reduceMotion() || !document.body.animate) { openEntry(null); return; }
  bursting = true;
  const r = fab.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  // หลุมดำตอบสนองตอนกลืนมวลสาร: หดเกร็งเล็กน้อย → ขยายบวม + ออร่าวาบสว่าง + วงโฟตอน/พลาสมาหมุนกระชากเร็ว
  const bh = fab.querySelector('.bh');
  if (bh) bh.animate([
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(.91) rotate(4deg)', offset: 0.16 },
    { transform: 'scale(1.30) rotate(-9deg)', offset: 0.62 },
    { transform: 'scale(.96) rotate(2deg)', offset: 0.84 },
    { transform: 'scale(1) rotate(0deg)' }
  ], { duration: 720, easing: 'cubic-bezier(.25, .1, .2, 1)' });
  const glow = fab.querySelector('.bh-glow');
  if (glow) glow.animate([
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(1.54)', opacity: 1, offset: 0.60 },
    { transform: 'scale(1)', opacity: 1 }
  ], { duration: 680, easing: 'cubic-bezier(.3, 0, .2, 1)' });
  const ring = fab.querySelector('.bh-ring');
  if (ring) ring.animate([
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(240deg)' }
  ], { duration: 640, easing: 'cubic-bezier(.45, .05, .2, 1)' });
  const lens = fab.querySelector('.bh-lensing');
  if (lens) lens.animate([
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(-160deg)' }
  ], { duration: 640, easing: 'cubic-bezier(.45, .05, .2, 1)' });
  swallowTabs(cx, cy);
  const t0 = performance.now();
  // เฟรมถัดไปสร้างหน้าจดระหว่างที่บาร์กำลังถูกกลืน แล้วให้วงหลุมดำเริ่มขยายกลืนจอต่อเนื่องทันที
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
    buzz(6);
    S.hideBal = !S.hideBal;
    LS.set('ttm_hide', S.hideBal);
    syncEyeBtn();
    springEl($('#btn-eye'), [{ transform: 'scale(.86)' }, { transform: 'scale(1.08)', offset: 0.5 }, { transform: 'scale(1)' }], 240);
  });
}
syncEyeBtn();
// เลนส์บิดพิกเซลพื้นหลังจริงรอบปุ่มหลุมดำ (Experimental): สร้าง displacement map 132×132 ด้วย canvas ครั้งเดียวเมื่อผู้ใช้เปิดสวิตช์
// ถ้าปิดอยู่ (ค่าเริ่มต้น) จะไม่สร้าง SVG filter และไม่กินการ์ดจอเพิ่มเลย
function ensureBhLens() {
  if ($('#bh-lens-svg')) return;
  const N = 132, half = (N - 1) / 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext && cv.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(N, N);
  const d = img.data;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (x - half) / half, dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      let ux = 0, uy = 0;
      if (r > 0.001 && r < 1) {
        const nx = dx / r, ny = dy / r;
        // ขอบนอก r=1 เป็น 0 สนิท (ไร้รอยต่อ) แรงสุดแถวขอบโฟตอน r≈0.32..0.55 + บิดวนตามการหมุนของหลุมดำ
        const env = Math.pow(1 - r, 1.65) * sm(0.08, 0.26, r);
        const rad = -0.92 * env;
        const swirl = 0.42 * env * (1 - 0.3 * r);
        ux = Math.max(-0.5, Math.min(0.5, nx * rad - ny * swirl));
        uy = Math.max(-0.5, Math.min(0.5, ny * rad + nx * swirl));
      }
      const i = (y * N + x) * 4;
      d[i] = Math.max(0, Math.min(255, Math.round(128 + ux * 254)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round(128 + uy * 254)));
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const svg = el('svg', { id: 'bh-lens-svg', 'aria-hidden': 'true', style: 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none' });
  const flt = el('filter', { id: 'bh-lens', x: '0%', y: '0%', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' });
  flt.append(
    el('feImage', { x: '0', y: '0', width: String(N), height: String(N), preserveAspectRatio: 'none', result: 'map', href: cv.toDataURL('image/png') }),
    el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: '44', xChannelSelector: 'R', yChannelSelector: 'G' })
  );
  const defs = el('defs', {});
  defs.append(flt);
  svg.append(defs);
  document.body.append(svg);
}
function syncBhWarp() {
  if (S.bhWarp) ensureBhLens();
  else { const svg = $('#bh-lens-svg'); if (svg) svg.remove(); }
  document.body.classList.toggle('bh-warp-on', !!S.bhWarp);
}
syncBhWarp();
$('#btn-refresh').addEventListener('click', () => syncNow(false));
window.addEventListener('online', () => { updateSync(); syncNow(true); });
window.addEventListener('offline', updateSync);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.cfg && Date.now() - S.lastTry > 5000) syncNow(true);
});
// Polling: เปิดแอพค้างไว้ก็ได้ข้อมูลล่าสุดเอง (รวมถึงที่แก้ใน Google Sheet ตรง ๆ)
setInterval(() => {
  if (document.visibilityState === 'visible') updateSky(new Date(), S.view);   // แสงขอบฟ้าตอนพระอาทิตย์ตก/ขึ้นค่อย ๆ เปลี่ยนตามเวลา
  if (document.visibilityState !== 'visible' || !navigator.onLine || !S.cfg || S.view === 'setup') return;
  if (Date.now() - S.lastTry >= POLL_MS) syncNow(true);
  else updateSync();
}, 5000);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installEvt = e; if (S.view === 'wallets') render(); });
// อัปเดตแอพ: เช็คเวอร์ชันใหม่ทุกครั้งที่กลับมาเปิดแอพ (มือถือมักไม่ได้ปิดแอพจริง แค่พักไว้เบื้องหลัง)
// พอเวอร์ชันใหม่พร้อม ขึ้นปุ่มให้แตะโหลดใหม่ (ไม่รีโหลดเอง เผื่อกำลังจดอยู่)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('มีเวอร์ชันใหม่ของแอพ', { label: 'โหลดใหม่', fn: () => location.reload() });
    hadController = true;
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update().catch(() => {});      // เช็คทันทีตอนเปิด (ไม่รอเบราว์เซอร์ ซึ่งอาจเช็คช้าไปหนึ่งรอบ)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}

render();
updateSync();
if (S.cfg) syncNow(true);
