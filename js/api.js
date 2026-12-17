'use strict';
/* TT Money v3 — API, Sync Queue, History Prefetch & Presets Sync */

class ApiError extends Error {
  constructor(msg, offline) {
    super(msg);
    this.offline = !!offline;
  }
}

async function api(action, args) {
  if (!S.cfg) throw new ApiError('ยังไม่ได้ตั้งค่าการเชื่อมต่อ');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 25000);
  let res;
  try {
    res = await fetch(S.cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: S.cfg.token, action, args: args || {} }),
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
  if (!body.ok) throw new ApiError(body.error === 'unauthorized' ? 'Token ไม่ถูกต้อง แก้ได้ที่หน้ากระเป๋า > ตั้งค่าการเชื่อมต่อ' : body.error);
  return body.data;
}

function updateSync() {
  const el = $('#sync');
  if (!el) return;
  let state = 'ok', text = '';
  if (!S.cfg) { el.textContent = ''; el.dataset.state = ''; return; }
  if (!navigator.onLine) { state = 'off'; text = 'ออฟไลน์'; }
  else if (S.sending) { state = 'busy'; text = 'กำลังบันทึก…'; }
  else if (S.refreshing) { state = 'busy'; text = 'กำลังซิงค์…'; }
  else if (S.lastRefresh) text = 'ล่าสุด ' + hhmm(S.lastRefresh);
  if (S.queue.length) { if (state !== 'off') state = 'pending'; text += (text ? ' · ' : '') + `รอส่ง ${S.queue.length}`; }
  el.dataset.state = state;
  el.textContent = text;
  const refBtn = $('#btn-refresh');
  if (refBtn) refBtn.classList.toggle('spin', !!S.refreshing);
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
        if (!S.server || JSON.stringify(boot) !== JSON.stringify(S.server)) S.server = boot;
        if (S.presetsLocal && !S.presetsSaving && samePresets(boot.presets, S.presetsLocal)) S.presetsLocal = null;
        S.serverEpoch = ep; S.lastRefresh = Date.now();
        LS.set('ttm_boot', boot);
        pruneOps();
      } catch (e) {
        if (!silent) toast(e.message);
      }
    } while (refreshAgain);
    S.refreshing = false; refreshP = null;
    updateSync();
    render({ bg: true });
    if (S.view === 'list' && S.month) loadList(S.month, true);
    else if (!S.lists[curMonth()] || S.lists[curMonth()].dirty) loadList(curMonth(), true);
    setTimeout(() => { ensureHistory(); if (typeof warmGuess === 'function') warmGuess(); }, 3000);
  })();
  return refreshP;
}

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
    try {
      const r = await api('listTransactions', { month, limit: 500 });
      const old = S.lists[month];
      if (old && old.epoch === ep && !old.dirty && JSON.stringify(old.data) === JSON.stringify(r)) { /* keep */ }
      else S.lists[month] = { data: r, epoch: ep, dirty: ep < S.epoch };
      delete S.listErr[month];
      saveLists();
    } catch (e) {
      if (!S.lists[month]) S.listErr[month] = e.message;
      else if (!bg) toast(e.message);
    } finally {
      delete listLoading[month];
    }
    if (S.view === 'list' && S.month === month) render({ bg: true });
    else if (S.view === 'home' && month === curMonth()) render({ bg: true });
  })();
  return listLoading[month];
}

let flushing = false;
async function flushQueue() {
  if (flushing || !S.queue.length || !S.cfg) return;
  flushing = true;
  updateSync();
  try {
    while (S.queue.length) {
      const batch = S.queue[0];
      const op = S.ops.find((o) => o.key === batch.clientId);
      try {
        await api('addTransactions', { clientId: batch.clientId, items: batch.items });
        if (op) confirmOp(op);
      } catch (e) {
        if (e.offline || /Token ไม่ถูกต้อง|unauthorized/i.test(e.message)) break;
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
}
const syncNow = (silent) => flushQueue().then(() => refresh(silent));

// ------------------------------------------------------------ History & Insight Cache
const histPack = (t) => [t.id, normDT(t.dateTime), t.type, t.category || '', Number(t.amount) || 0, t.wallet || '', t.toWallet || '', t.note || ''];
const histUnpack = (a) => ({ id: a[0], dateTime: a[1], type: a[2], category: a[3], amount: a[4], wallet: a[5], toWallet: a[6], note: a[7] });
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
    else for (const m of months) got[m] = (await api('listTransactions', { month: m, limit: 500 })).items || [];
    S.hist = { cur: cm, at: Date.now(), months: Object.fromEntries(months.map((m) => [m, got[m].filter((t) => !t.deleted).map(histPack)])) };
    LS.set('ttm_hist', S.hist);
    if (S.view === 'home') render({ bg: true });
    if (typeof warmGuess === 'function') warmGuess();
  } catch (e) { /* retry next sync */ } finally { histLoading = false; }
}

let histMemo = { key: '', items: [] };
function historyItems() {
  if (!S.boot) return [];
  const cm = curMonth();
  const key = [dataSig(), homeDataSig(),
    Array.from({ length: HIST_MONTHS }, (_, i) => { const L = S.lists[shiftMonth(cm, -(i + 1))]; return L ? oid(L.data) : 0; }).join('.')].join('|');
  if (histMemo.key === key) return histMemo.items;
  const items = [];
  const cur = deriveListFor(cm);
  if (cur) items.push(...cur.items);
  else items.push(...(S.boot.recent || []).filter((t) => normDT(t.dateTime).slice(0, 7) === cm));
  for (let i = 1; i <= HIST_MONTHS; i++) {
    const m = shiftMonth(cm, -i);
    if (S.lists[m]) items.push(...deriveListFor(m).items);
    else if (S.hist && S.hist.months && S.hist.months[m]) items.push(...S.hist.months[m].map(histUnpack));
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

async function loadSearchRange() {
  if (rangeLoading) return;
  const months = Array.from({ length: SEARCH_MONTHS }, (_, i) => shiftMonth(curMonth(), -i)).filter((m) => !S.lists[m]);
  if (!months.length) return;
  rangeLoading = true;
  const ep = S.epoch;
  try {
    const r = await api('listTransactions', { months, limit: 500 });
    if (r && r.months) {
      for (const m of months) if (r.months[m]) { S.lists[m] = { data: r.months[m], epoch: ep }; delete S.listErr[m]; }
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
  let i = 0;
  const worker = async () => {
    while (i < months.length) {
      const m = months[i++];
      await loadList(m, true);
      if (S.view === 'list' && S.q) fillListResults();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  rangeLoading = false;
  if (S.view === 'list' && S.q) fillListResults();
}

// ------------------------------------------------------------ Presets Sync
const normPreset = (p) => ({
  label: String(p.label || '').trim(),
  type: p.type || 'Expense',
  category: String(p.category || '').trim(),
  subCategory: String(p.subCategory || '').trim(),
  amount: Number(p.amount) > 0 ? Math.round(Number(p.amount) * 100) / 100 : null,
  wallet: String(p.wallet || '').trim()
});
const samePresets = (a, b) => JSON.stringify((a || []).map(normPreset)) === JSON.stringify((b || []).map(normPreset));
const presetList = () => (S.boot && S.boot.presets) || [];

async function savePresetList(list, okMsg) {
  const prev = S.presetsLocal;
  const next = list.map(normPreset);
  S.presetsLocal = next; S.presetsSaving = (S.presetsSaving || 0) + 1;
  render({ bg: true });
  if (S.sheetMode === 'presets' && typeof renderPresetManager === 'function') renderPresetManager();
  try {
    const r = await api('savePresets', { presets: next });
    if (r && Array.isArray(r.presets) && S.presetsLocal === next) S.presetsLocal = r.presets.map(normPreset);
    if (okMsg && S.sheetMode !== 'presets') toast(okMsg);
    return true;
  } catch (e) {
    if (S.presetsLocal === next) S.presetsLocal = prev;
    toast(/unknown action/.test(e.message) ? 'ต้องอัปเดต backend (Code.gs) ก่อน ถึงจะแก้ปุ่มจดเร็วได้' : 'บันทึกปุ่มจดเร็วไม่ได้: ' + e.message);
    render({ bg: true });
    if (S.sheetMode === 'presets' && typeof renderPresetManager === 'function') renderPresetManager();
    return false;
  } finally { S.presetsSaving = Math.max(0, (S.presetsSaving || 1) - 1); }
}
