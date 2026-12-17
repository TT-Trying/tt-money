'use strict';
/* TT Money v3 — State Store, Optimistic UI Engine & DOM Helpers */

const APP_VERSION = '3.0.0';
const TYPE_LABEL = { Expense: 'รายจ่าย', Income: 'รายรับ', Transfer: 'โอนย้าย' };
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const TH_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const TH_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const RENT_CATEGORY = 'ค่าห้องรายเดือน';
const VIEWS = ['home', 'list', 'wallets'];
const POLL_MS = 60000;
const MAX_CACHED_LISTS = 4;
const HIST_MONTHS = 12;
const HIST_TTL = 6 * 3600e3;
const SEARCH_MONTHS = 12;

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

const clone = (o) => (o == null ? o : (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o))));

/** @type {Record<string, Promise<any>>} */
const listLoading = {};
let rangeLoading = false;

const S = {
  cfg: LS.get('ttm_cfg', null),
  server: LS.get('ttm_boot', null),
  serverEpoch: 0,
  lists: {},
  listErr: {},
  queue: Array.isArray(LS.get('ttm_queue', [])) ? LS.get('ttm_queue', []) : [],
  ops: [],
  epoch: 0,
  boot: null,
  list: null,
  view: 'home',
  homeLens: 'budget',      // 'budget' | 'forecast' | 'sky'
  homeShowCats: false,     // expand/collapse category column chart in Folio Sheet
  recWallet: null,         // wallet name with inline Quick Reconcile open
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
  openWallets: new Set(),
  drafts: {},
  notBill: Array.isArray(LS.get('ttm_notbill', [])) ? LS.get('ttm_notbill', []) : [],
  hist: LS.get('ttm_hist', null),
  viewKey: {}, derivedSig: '', presetsLocal: null, presetsSaving: 0,
  q: '', searchScope: 'month', searchNear: 0, flipWallet: null, celebrateWallet: null,
  closeWatcher: null, ignorePop: false,
  fxBusy: false, sheetMode: 'entry', pm: null,
  swallow: null, swallowKids: null, swallowTo: null
};
for (const [m, data] of Object.entries(LS.get('ttm_lists', {}))) S.lists[m] = { data, epoch: 0 };

// ------------------------------------------------------------ DOM & Formatters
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
const NF_INT = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
const money = (n) => NF_MONEY.format(Number(n || 0));
const normDT = (s) => String(s || '').replace('T', ' ').slice(0, 16);
const hhmm = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowHM = () => nowLocal().slice(11, 16);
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
const share = (t) => Number(t.myShare !== undefined && t.myShare !== null && t.myShare !== '' ? t.myShare : t.amount) || 0;

// ------------------------------------------------------------ Optimistic Ops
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
  if (cap && out.length >= cap && k < normDT(out[out.length - 1].dateTime)) return out;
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
    } else if (t.type === 'Income') sm.incomeTotal = round2(Number(sm.incomeTotal || 0) + amt * sign);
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
    if (S.presetsLocal) b.presets = clone(S.presetsLocal);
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
  eachTx(op, (t) => { t.pending = false; t.queued = false; });
}
function dropOp(op) { S.ops = S.ops.filter((o) => o !== op); }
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

// ------------------------------------------------------------ View Cache Signatures
const OID = new WeakMap(); let oidN = 0;
const oid = (o) => (o && typeof o === 'object' ? (OID.get(o) || (OID.set(o, ++oidN), oidN)) : 0);
function dataSig() {
  const L = S.month && S.lists[S.month];
  const ops = S.ops.map((o) => oid(o) + ':' + o.kind + (o.confirmed || 0) + (o.items || [o.after || o.tx]).map((t) => (t && t.pending ? 'p' : '') + (t && t.queued ? 'q' : '')).join('')).join(',');
  return [oid(S.server), oid(S.presetsLocal), S.serverEpoch, S.month, L ? oid(L.data) + ':' + L.epoch : '-', S.listErr[S.month] || '', ops].join('|');
}
function homeDataSig() {
  const L = S.lists[curMonth()];
  return oid(S.hist) + '/' + (L ? oid(L.data) + ':' + L.epoch : '-') + '/' + ymdOf(new Date()) + '/' + S.notBill.join(',');
}
function viewSig(cur) {
  const now = new Date();
  return [
    cur, dataSig(), S.queue.length, !!S.installEvt, greeting(now), now.toDateString(),
    cur === 'home' ? [moonText(now), now.getHours(), homeDataSig(), S.homeLens, S.homeShowCats ? 'c1' : 'c0'].join(':') : '',
    cur === 'list' ? S.typeFilter + ':' + now.getHours() : '',
    cur === 'wallets' ? (S.bhWarp ? 'w1' : 'w0') + ':' + (S.recWallet || '') : ''
  ].join('|');
}
