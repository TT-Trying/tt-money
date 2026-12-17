'use strict';
/* TT Money v3 — Smart-First Entry Sheet, Keypad, Guess Helper, When Panel & Preset Manager */

const HAS_CW = typeof window.CloseWatcher === 'function';
let sheetTimer = null, sheetOpenTimer = null, coverTimer = null, voidSparkTimer = null, ignorePopTimer = null;

function defaultWallet() {
  const ns = walletNames();
  return ns.includes('เงินสด') ? 'เงินสด' : (ns[0] || '');
}
function walletForCategory(cat, fallback) {
  const m = LS.get('ttm_catWallet', {});
  const w = cat && m[cat.trim()];
  return (w && walletNames().includes(w)) ? w : fallback;
}

function disarmSheetClose(fromPop) {
  if (S.closeWatcher) {
    const w = S.closeWatcher;
    S.closeWatcher = null;
    try { w.destroy(); } catch (e) { /* ignore */ }
  }
  if (!fromPop && history.state && history.state.ttmSheet) {
    S.ignorePop = true;
    clearTimeout(ignorePopTimer);
    ignorePopTimer = setTimeout(() => { S.ignorePop = false; }, 500);
    history.back();
  }
}

function armSheetClose() {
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
    } catch (e) { /* fallback */ }
  }
  if (history.state && history.state.ttmSheet) return;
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
  return (maxR / 49.9) * 1.06;
}

function setCover(open, delay) {
  clearTimeout(coverTimer);
  const b = document.body.classList;
  if (!open) { b.remove('sheet-anim', 'sheet-covered'); return; }
  b.add('sheet-anim');
  coverTimer = setTimeout(() => { b.remove('sheet-anim'); if (sheetOpen()) b.add('sheet-covered'); }, 420 + (delay || 0));
}

function showSheet(opts) {
  opts = opts || {};
  const s = $('#sheet');
  clearTimeout(sheetTimer); clearTimeout(sheetOpenTimer); clearVoid();
  S.closeWait = false;
  s.style.transform = '';
  $('#main').style.transform = ''; $('#main').style.opacity = '';
  s.classList.remove('closing', 'dragging', 'snap-back', 'uncover', 'grow');
  s.style.transformOrigin = ''; s.style.opacity = '';
  s.getAnimations().forEach((a) => a.cancel());
  s.hidden = false;
  seasonApply(s);
  document.body.style.overflow = 'hidden';
  document.body.classList.add('sheet-open');
  if ($('#toast') && !$('#toast').hidden) hideToast();
  armSheetClose();
  if (opts.grow && !reduceMotion() && s.animate) {
    const g = opts.grow, v = $('#bh-void');
    S.growFrom = g;
    s.classList.add('grow');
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

function closeSheet(opts) {
  opts = opts || {};
  const s = $('#sheet');
  if (!s || s.hidden || s.classList.contains('closing') || S.closeWait) return;
  disarmSheetClose(opts.fromPop);
  clearTimeout(sheetOpenTimer);
  seasonClear();
  const covered = document.body.classList.contains('sheet-covered');
  setCover(false);
  const go2 = () => {
    if (!S.closeWait) return;
    S.closeWait = false;
    s.classList.remove('uncover');
    document.body.style.overflow = '';
    document.body.classList.remove('sheet-open');
    $('#main').style.transform = ''; $('#main').style.opacity = '';
    s.style.transform = '';
    s.classList.remove('dragging', 'snap-back', 'opening');
    clearVoid();
    if (reduceMotion()) { s.hidden = true; s.classList.remove('grow'); if (S.swallow) spitTabs(); return; }
    clearTimeout(sheetTimer);
    const shrink = opts.burst && s.classList.contains('grow') && s.animate;
    if (!shrink) s.classList.remove('grow');
    s.classList.add('closing');
    let dur = 230;
    if (shrink) {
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
      if (S.swallow) spitTabs();
      else if (opts.burst) fabPop();
    }, dur);
  };
  if (!covered || reduceMotion()) { S.closeWait = true; go2(); return; }
  S.closeWait = true;
  s.classList.add('uncover');
  requestAnimationFrame(() => requestAnimationFrame(go2));
}

function applyPreset(target, p, f) {
  f = f || target;
  const wallet = p.wallet && walletNames().includes(p.wallet) ? p.wallet : (f.walletTouched ? f.wallet : walletForCategory(p.category, f.wallet || defaultWallet()));
  Object.assign(target, {
    type: p.type, category: p.category, subCategory: p.subCategory || '', note: p.label, customCat: false,
    amount: p.amount ? String(p.amount) : (f.amount || ''), wallet
  });
}

function openEntry(tx, opts) {
  if (!S.boot) return;
  if (tx && (tx.pending || tx.queued || String(tx.id || '').startsWith('tmp-'))) { toast('รายการนี้กำลังซิงค์ แก้ได้ในอีกแป๊บนึงนะ'); return; }
  if (tx) {
    S.form = {
      editId: tx.id, orig: tx, legacy: tx.source === 'legacy', type: tx.type, amount: String(tx.amount), category: tx.category,
      subCategory: tx.subCategory || '', wallet: tx.wallet || '', toWallet: tx.toWallet || '', note: tx.note || '',
      dateTime: tx.dateTime ? normDT(tx.dateTime).replace(' ', 'T') : nowLocal(),
      split: tx.type === 'Expense' && tx.myShare != null && tx.myShare !== '' && Number(tx.myShare) !== Number(tx.amount),
      myShare: String(tx.myShare ?? tx.amount), topup: false, topupFrom: '', topupAmount: '', rentForMonth: tx.rentForMonth || '',
      customCat: false, timeNow: false, whenOpen: false, showExtras: false
    };
  } else {
    S.form = {
      editId: null, legacy: false, type: 'Expense', amount: '', category: '', subCategory: '', wallet: defaultWallet(),
      toWallet: '', note: '', dateTime: nowLocal(), split: false, myShare: '', topup: false, topupFrom: '', topupAmount: '',
      rentForMonth: curMonth(), customCat: false, timeNow: true, whenOpen: false, showExtras: false
    };
  }
  if (opts && opts.preset) { applyPreset(S.form, opts.preset); S.form.catBy = S.form.noteBy = 'preset'; }
  else if (!tx) autoGuess(S.form);
  S.segPrev = null;
  S.sheetMode = 'entry';
  showSheet(opts);
  renderSheet();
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
  if (f.type !== 'Transfer' && !f.category.trim()) return 'เลือกหมวดก่อน';
  if (!(f.legacy && !f.wallet) && !names.includes(f.wallet)) return 'เลือกกระเป๋าก่อน';
  if (f.type === 'Transfer') {
    if (!(f.legacy && !f.toWallet) && !names.includes(f.toWallet)) return 'เลือกกระเป๋าปลายทาง';
    if (f.toWallet && f.toWallet === f.wallet) return 'กระเป๋าต้นทางกับปลายทางต้องต่างกัน';
  }
  if (f.type === 'Expense' && f.split) {
    const m = Number(f.myShare);
    if (f.myShare === '' || !(m >= 0) || m > amt) return 'ส่วนของฉันต้องอยู่ระหว่าง 0 ถึงจำนวนเงิน';
  }
  if (f.type === 'Expense' && f.topup && !f.editId) {
    const ta = Number(f.topupAmount);
    if (!names.includes(f.topupFrom)) return 'เลือกกระเป๋าที่ถูกดึงเงินมาเติม';
    if (f.topupFrom === f.wallet) return 'กระเป๋าที่เติมต้องไม่ใช่กระเป๋าเดียวกับที่จ่าย';
    if (!(ta > 0)) return 'ใส่ยอดที่ถูกเติม';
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

const ERR_TARGET = { 'เลือกหมวดก่อน': '.cat-flow', 'เลือกกระเป๋าก่อน': '[data-wgroup="main"]', 'เลือกกระเป๋าปลายทาง': '[data-wgroup="to"]' };
function showEntryError(msg) {
  const el = $('#entry-err');
  if (!el) return;
  el.textContent = msg; el.hidden = false;
  const rm = reduceMotion() || !el.animate;
  if (!rm) el.animate([{ opacity: 0, transform: 'translate3d(-8px, 0, 0) scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3, 1.35, .6, 1)' });
  const sel = ERR_TARGET[msg];
  const sec = sel && $('#sheet ' + sel) && $('#sheet ' + sel).closest('.sec');
  if (sec) {
    sec.classList.remove('need'); void sec.offsetWidth; sec.classList.add('need');
    setTimeout(() => sec.classList.remove('need'), 1600);
    const sc = $('.sheet-scroll'), sr = sec.getBoundingClientRect(), cr = sc.getBoundingClientRect();
    if (sr.top < cr.top || sr.bottom > cr.bottom) sec.scrollIntoView({ block: 'nearest', behavior: rm ? 'auto' : 'smooth' });
  }
  const d = sec || $('#amount-display');
  if (d && !rm) {
    d.animate([
      { transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(-7px, 0, 0)', offset: 0.2 },
      { transform: 'translate3d(7px, 0, 0)', offset: 0.4 }, { transform: 'translate3d(-5px, 0, 0)', offset: 0.65 },
      { transform: 'translate3d(4px, 0, 0)', offset: 0.85 }, { transform: 'translate3d(0, 0, 0)' }
    ], { duration: 340, easing: 'ease-out' });
  }
  buzz([10, 40, 10]);
}
function reopenWithError(saved, msg) {
  S.sheetMode = 'entry'; S.form = saved; showSheet(); renderSheet(); showEntryError(msg);
}

async function submitEntry() {
  const f = S.form;
  if (!f || !sheetOpen() || S.fxBusy) return;
  const fromGuess = !f.amount && f.amountGuess > 0 && !f.editId;
  if (fromGuess) f.amount = String(f.amountGuess);
  const problem = validate(f);
  if (problem) { if (fromGuess) f.amount = ''; showEntryError(problem); return; }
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
  if (f.timeNow) f.dateTime = nowLocal();
  const saved = { ...f };
  buzz(12);
  await saveFx(f.type);

  if (f.editId) {
    const op = { kind: 'update', before: f.orig, after: { ...f.orig, ...baseItem(f), dateTime: normDT(f.dateTime), pending: true }, confirmed: 0 };
    closeSheet();
    S.ops.push(op); afterPaint(() => render());
    S.sending++; updateSync();
    try {
      await api('updateTransaction', { id: f.editId, fields: baseItem(f) });
      confirmOp(op); toast('แก้ไขแล้ว');
    } catch (e) {
      dropOp(op); render(); reopenWithError(saved, 'แก้ไขไม่สำเร็จ: ' + e.message);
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
  closeSheet();
  const op = addOpFromBatch(batch, false);
  afterPaint(() => render());
  toast(`จดแล้ว ${f.type === 'Income' ? '+' : f.type === 'Expense' ? '−' : ''}${money(f.amount)} ${f.note.trim() || f.category || ''}`);
  S.sending++; updateSync();
  try {
    await api('addTransactions', batch);
    confirmOp(op); render({ bg: true });
  } catch (e) {
    if (e.offline) {
      S.queue.push(batch); LS.set('ttm_queue', S.queue);
      op.items.forEach((t) => { t.queued = true; });
      render({ bg: true });
      toast('ยังไม่มีเน็ต เก็บรายการไว้ในเครื่องก่อน จะส่งให้เองเมื่อออนไลน์');
    } else {
      dropOp(op); render(); reopenWithError(saved, 'บันทึกไม่สำเร็จ: ' + e.message);
    }
  } finally { S.sending--; updateSync(); }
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
  S.ops.push(op); render();
  buzz(15);
  const done = api('deleteTransaction', { id }).then(() => { confirmOp(op); return true; }, (e) => {
    dropOp(op); render(); toast('ลบไม่สำเร็จ: ' + e.message); return false;
  });
  toast('ลบรายการแล้ว', { label: 'เลิกทำ', fn: async () => {
    const back = { kind: 'add', items: [{ ...tx, pending: true }], confirmed: 0 };
    S.ops.push(back); render();
    try {
      if (!(await done)) { dropOp(back); render(); return; }
      await api('restoreTransaction', { id });
      confirmOp(back); toast('กู้คืนแล้ว');
    } catch (e) { dropOp(back); render(); toast(e.message); }
    refresh(true);
  } });
  if (await done) refresh(true);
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
    amtEl = h('span', { class: 'amt guess' }, '~' + money(S.form.amountGuess));
    d.replaceChildren(curSym, amtEl);
  } else {
    amtEl = h('span', { class: 'amt' }, shown);
    d.replaceChildren(curSym, amtEl);
    if (mode === 'del') springEl(amtEl, [{ transform: 'translate3d(-6px, 0, 0) scale(.965)' }, { transform: 'translate3d(0, 0, 0) scale(1)' }], 175);
  }
  const save = $('#entry-save');
  if (save) {
    const g = !a && S.form.amountGuess > 0 ? money(S.form.amountGuess) : null;
    save.replaceChildren(...[h('span', null, 'บันทึก'), Number(a) > 0 ? h('small', { class: 'num' }, '฿' + shown) : g ? h('small', { class: 'num' }, '฿' + g) : null].filter(Boolean));
    if (woke || mode === 'preset') springEl(save, [{ transform: 'scale(.95)' }, { transform: 'scale(1.03)', offset: 0.5 }, { transform: 'scale(1)' }], 250);
  }
  const errEl = $('#entry-err');
  if (errEl) errEl.hidden = true;
}

// ------------------------------------------------------------ When Panel
const TIME_SLOTS = [['เช้า', '08:00'], ['เที่ยง', '12:00'], ['บ่าย', '15:00'], ['เย็น', '18:00'], ['ค่ำ', '21:00']];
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
    return h('button', {
      type: 'button', class: 'day-chip', 'aria-pressed': String(ymd === d),
      onclick: () => set({ dateTime: ymd + 'T' + (f.timeNow && i !== 0 ? (usualTime(f) || '12:00') : f.dateTime.slice(11, 16)), timeNow: f.timeNow && i === 0, snapUsual: f.timeNow && i !== 0 }, true, { day: ymd })
    }, h('span', { class: 'dw' }, i === 0 ? 'วันนี้' : i === 1 ? 'เมื่อวาน' : TH_DAYS[x.getDay()]), h('b', { class: 'num' }, x.getDate()), h('span', { class: 'dm' }, TH_MONTHS[x.getMonth()]));
  };
  const strip = h('div', { class: 'day-strip' }, days.map(dayBtn));
  if (!days.some((x) => ymdOf(x) === d)) {
    const [y, m, dd] = d.split('-').map(Number);
    strip.prepend(dayBtn(new Date(y, m - 1, dd)));
  }
  const other = h('input', {
    type: 'date', class: 'sr-date', 'aria-label': 'เลือกวันอื่น', max: ymdOf(today), value: d,
    onchange: (e) => { if (e.target.value) set({ dateTime: e.target.value + 'T' + f.dateTime.slice(11, 16), timeNow: false }); }
  });
  strip.append(h('label', { class: 'day-chip other' }, h('span', { class: 'dw' }, 'วันอื่น'), h('b', null, uiIcon('calendar', 18)), h('span', { class: 'dm' }, 'ปฏิทิน'), other));
  other.addEventListener('click', () => { try { other.showPicker(); } catch (e) { /* ignore */ } });

  const isToday = d === ymdOf(today);
  const usual = usualTime(f);
  const slots = h('div', { class: 'chips' },
    isToday ? h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!!f.timeNow), onclick: () => set({ dateTime: d + 'T' + nowHM(), timeNow: true }) }, 'ตอนนี้') : null,
    usual && !TIME_SLOTS.some((x) => x[1] === usual) ? h('button', {
      type: 'button', class: 'chip usual', 'aria-pressed': String(!f.timeNow && t === usual),
      onclick: () => set({ dateTime: d + 'T' + usual, timeNow: false })
    }, `ปกติ ${usual}`) : null,
    TIME_SLOTS.map(([lbl, hm]) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(!f.timeNow && t === hm),
      onclick: () => set({ dateTime: d + 'T' + hm, timeNow: false })
    }, `${lbl} ${hm.slice(0, 2)}`)));
  const step = (mins, label) => h('button', {
    type: 'button', class: 'step', 'aria-label': label,
    onclick: () => set({ dateTime: f.dateTime.slice(0, 11) + shiftTime(f.dateTime.slice(11, 16), mins), timeNow: false })
  }, mins > 0 ? '+' : '−');
  const tin = (val, label) => h('input', { class: 'tf-in num', type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': label, value: val });
  const hIn = tin(t.slice(0, 2), 'ชั่วโมง'), mIn = tin(t.slice(3, 5), 'นาที');
  const commit = () => {
    const hh = Math.min(23, Math.max(0, parseInt(hIn.value, 10) || 0));
    const mm = Math.min(59, Math.max(0, parseInt(mIn.value, 10) || 0));
    f.dateTime = d + 'T' + pad(hh) + ':' + pad(mm); f.timeNow = false;
    const pill = $('.when-pill .when-txt'); if (pill) pill.textContent = whenLabel(f);
  };
  for (const inp of [hIn, mIn]) {
    inp.addEventListener('focus', () => { inp._fresh = true; try { inp.select(); } catch (e) { /* ignore */ } });
    inp.addEventListener('beforeinput', (e) => { if (inp._fresh && e.inputType === 'insertText') inp.value = ''; inp._fresh = false; });
    inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 2); commit(); if (inp === hIn && inp.value.length === 2) mIn.focus(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('blur', () => { commit(); inp.value = pad(inp === hIn ? f.dateTime.slice(11, 13) : f.dateTime.slice(14, 16)); });
  }
  return h('div', { class: 'when-panel' },
    h('span', { class: 'lbl' }, 'วันไหน'), strip,
    h('span', { class: 'lbl' }, 'กี่โมง'), slots,
    h('div', { class: 'time-fine' },
      h('div', { class: 'tf-group' }, step(-60, 'ลดชั่วโมง'), h('div', { class: 'tf-val' }, hIn, h('span', null, 'ชม.')), step(60, 'เพิ่มชั่วโมง')),
      h('b', { class: 'tf-colon' }, ':'),
      h('div', { class: 'tf-group' }, step(-5, 'ลด 5 นาที'), h('div', { class: 'tf-val' }, mIn, h('span', null, 'นาที')), step(5, 'เพิ่ม 5 นาที'))),
    h('button', { type: 'button', class: 'btn sm', onclick: () => set({ whenOpen: false }) }, 'เสร็จ'));
}

// ------------------------------------------------------------ Smart Guess Helper
let gsMemo = { items: null, M: null };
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
  return { day, minute: +dt.slice(11, 13) * 60 + +dt.slice(14, 16), dow: (day + 4) % 7 };
}
const GUESS_FILL = 0.6;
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
function guessReact(f, patch) {
  delete f.snapUsual;
  if (f.editId) return;
  if ('type' in patch) {
    if (f.noteBy === 'guess') { f.note = ''; f.noteBy = null; }
    f.catBy = null; f.amountGuess = null; f.guessKey = null;
    autoGuess(f);
  } else if ('dateTime' in patch && f.catBy !== 'preset') {
    autoGuess(f);
    if (f.catBy === 'user') guessInCat(f);
    if (patch.snapUsual) { const u = usualTime(f); if (u) f.dateTime = f.dateTime.slice(0, 11) + u; }
  } else if (patch.catBy === 'user') {
    guessInCat(f);
  }
}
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
const noteCatText = (f) => `หมวด ${f.category} · เดาจากโน้ต`;
function syncSheetCat(f) {
  const sheet = $('#sheet');
  if (!sheet) return;
  sheet.querySelectorAll('.cat-flow .cat-pill[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(!f.customCat && b.dataset.cat === f.category)));
  sheet.querySelectorAll('[data-wgroup="main"] .chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.wallet === f.wallet)));
  const c = sheet.querySelector('.sheet-ctx'); if (c) c.replaceChildren(sheetCtx(f));
  const nc = $('#note-cat'); if (nc) { nc.hidden = f.catBy !== 'note'; nc.textContent = f.catBy === 'note' ? noteCatText(f) : ''; }
}
function sheetCtx(f) {
  return f.type === 'Transfer'
    ? h('span', null, h('b', null, f.wallet || 'เลือกกระเป๋า'), ' → ', h('b', null, f.toWallet || 'ปลายทาง'))
    : h('span', null, h('b', null, f.wallet || 'เลือกกระเป๋า'), ' · ', f.category ? h('b', null, f.category) : 'ยังไม่เลือกหมวด',
      f.catBy === 'guess' ? h('i', { class: 'ctx-guess' }, ' · แอพเดาให้') : null);
}
const usualTime = (f) => (f.type === 'Transfer' ? null : gsUsualTime(guessModel(), f.type, f.category, f.note));

function guessRow(f, set) {
  const chips = f.guesses.map((g) => {
    const k = catIconKey(g.note) || catIconKey(g.category);
    return h('button', {
      type: 'button', class: 'stamp guess', 'aria-pressed': String(f.guessKey === g.key),
      onclick: () => {
        buzz(6);
        const patch = {};
        applyGuess(patch, g, f);
        patch.walletTouched = f.walletTouched;
        if (f.walletTouched) delete patch.wallet;
        set(patch, true, { cat: g.category });
      }
    },
    k ? h('span', { class: 'st-ic', 'aria-hidden': 'true' }, svgIcon(k, 15)) : null,
    h('span', { class: 'st-txt' }, h('b', null, g.note || g.category), h('span', { class: 'num' }, g.amount > 0 ? '~฿' + money(g.amount) : g.category)));
  });
  if (f.catBy === 'guess') chips.push(h('button', { type: 'button', class: 'stamp guess no', onclick: () => { buzz(5); clearGuess(f); set({}); } },
    h('span', { class: 'st-txt' }, h('b', null, 'ไม่ใช่'), h('span', null, 'ล้างที่เดา'))));
  const acc = f.guessAcc ? `เดาถูก ${Math.round(f.guessAcc.hits / f.guessAcc.tried * 100)}%` : 'ยิ่งจดเยอะ ยิ่งเดาแม่น';
  return h('div', { class: 'sec' }, h('div', { class: 'sec-row' }, h('span', { class: 'lbl' }, 'แอพเดาให้'), h('span', { class: 'guess-acc' }, acc)),
    h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'แอพเดาให้' }, chips));
}

function keepAsPreset(f) {
  const p = normPreset({ label: f.note.trim() || f.category, type: f.type, category: f.category, subCategory: f.subCategory, amount: f.amount, wallet: '' });
  if (presetList().length >= 40 && !presetList().some((x) => x.label === p.label && x.type === p.type)) { toast('ปุ่มจดเร็วได้สูงสุด 40 ปุ่ม'); return; }
  buzz(8);
  savePresetList(presetList().filter((x) => !(x.label === p.label && x.type === p.type)).concat([p]), `เพิ่ม "${p.label}" เป็นปุ่มจดเร็วแล้ว`);
}

function noteSuggestions(f) {
  const seen = new Map(), seenIds = new Set();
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
  const q = gsWords(f.note), qn = q.join('');
  for (const e of seen.values()) e.m = q.length ? gsMatch(q, gsNorm(e.note)) : 0;
  return [...seen.values()]
    .filter((e) => (!f.category || e.same > 0 || q.length) && (!q.length || (e.m >= 0 && gsNorm(e.note) !== qn)))
    .sort((a, b) => (a.m - b.m) || (b.same - a.same) || (b.n - a.n) || (b.at > a.at ? 1 : -1))
    .slice(0, 6);
}

function fillNoteSugs(box, f, input) {
  const list = noteSuggestions(f);
  box.hidden = !list.length;
  box.replaceChildren(...list.map((e) => h('button', {
    type: 'button', class: 'chip note-sug',
    onclick: () => {
      buzz(5);
      f.note = e.note; input.value = e.note; f.noteBy = 'sug'; f.guessKey = null;
      noteToCategory(f);
      if (!f.amount && e.amount > 0) { f.amount = String(e.amount); f.amountGuess = null; updateAmount('preset'); }
      fillNoteSugs(box, f, input);
    }
  }, e.note, e.amount > 0 ? h('span', { class: 'num' }, '฿' + money(e.amount)) : null)));
}

// ------------------------------------------------------------ renderSheet
function renderSheet() {
  const f = S.form;
  const fx = S.sheetFx || {};
  S.sheetFx = null;
  const set = (patch, rerender = true, anim) => {
    Object.assign(f, patch);
    guessReact(f, patch);
    if (rerender) {
      S.sheetFx = anim || null;
      const y = $('.sheet-scroll') ? $('.sheet-scroll').scrollTop : 0;
      renderSheet();
      $('.sheet-scroll').scrollTop = y;
    }
  };
  const types = ['Expense', 'Income', 'Transfer'];
  const idx = types.indexOf(f.type);
  const segBlob = h('span', { class: 'seg-blob' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'ชนิดรายการ', 'data-type': f.type },
    h('span', { class: 'seg-thumb', 'aria-hidden': 'true' }, segBlob),
    types.map((t) => h('button', {
      type: 'button', 'aria-pressed': String(f.type === t), disabled: f.editId && f.legacy ? true : null,
      onclick: () => { if (f.type !== t) { buzz(6); set({ type: t, category: '', subCategory: '', customCat: false, split: false, topup: false }, true, { type: t }); } }
    }, TYPE_LABEL[t])));
  const from = S.segPrev === null ? idx : S.segPrev;
  seg.style.setProperty('--i', from);
  if (from !== idx) {
    requestAnimationFrame(() => requestAnimationFrame(() => seg.style.setProperty('--i', idx)));
    springEl(segBlob, [{ transform: 'scale3d(1, 1, 1)' }, { transform: 'scale3d(1.24, .88, 1)', offset: 0.38 }, { transform: 'scale3d(1, 1, 1)' }], 340);
  }
  S.segPrev = idx;

  const section = (label, ...kids) => h('div', { class: 'sec' }, h('span', { class: 'lbl' }, label), ...kids);
  const walletChips = (selected, onPick, exclude, group) => h('div', { class: 'chips scroll', 'data-wgroup': group || 'main' },
    walletNames().filter((n) => n !== exclude).map((n) => h('button', {
      type: 'button', class: 'chip', 'data-wallet': n, 'aria-pressed': String(n === selected),
      onclick: () => { buzz(5); onPick(n); }
    }, n)));

  const body = [];
  body.push(h('div', { class: 'when-row' },
    h('button', {
      type: 'button', class: 'when-pill' + (f.whenOpen ? ' open' : ''), 'aria-expanded': String(!!f.whenOpen),
      onclick: () => set({ whenOpen: !f.whenOpen }, true, !f.whenOpen ? { panel: '.when-panel' } : null)
    }, uiIcon('clock', 15), h('span', { class: 'when-txt' }, whenLabel(f)), h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 14))),
    h('p', { class: 'err', id: 'entry-err', role: 'alert', hidden: true })));
  if (f.whenOpen) body.push(whenPanel(f, set));

  if (!f.editId && f.type !== 'Transfer' && f.guesses && f.guesses.length) body.push(guessRow(f, set));

  const presets = presetList().filter((p) => p.type === f.type);
  if (!f.editId && (presets.length || f.type !== 'Transfer')) {
    const manage = h('button', { type: 'button', class: 'sec-link', onclick: () => { buzz(5); openPresetManager(); } }, 'จัดการ');
    body.push(h('div', { class: 'sec' }, h('div', { class: 'sec-row' }, h('span', { class: 'lbl' }, 'จดเร็ว'), manage),
      presets.length ? h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'จดเร็ว' }, presets.map((p) => {
        const pk = presetIcon(p);
        return h('button', {
          type: 'button', class: 'stamp', 'data-preset': p.label,
          onclick: () => {
            buzz(6);
            const before = f.wallet, patch = {};
            applyPreset(patch, p, f);
            Object.assign(patch, { catBy: 'preset', noteBy: 'preset', amountGuess: null, guessKey: null });
            set(patch, true, { preset: p.label, cat: p.category, wallet: patch.wallet !== before ? patch.wallet : null });
          }
        }, pk ? h('span', { class: 'st-ic', 'aria-hidden': 'true' }, svgIcon(pk, 15)) : null,
        h('span', { class: 'st-txt' }, h('b', null, p.label), h('span', { class: 'num' }, p.amount ? '฿' + money(p.amount) : p.category)));
      })) : h('p', { class: 'hint' }, 'ยังไม่มีปุ่มจดเร็ว')));
  }

  if (f.type === 'Transfer') {
    body.push(section('จากกระเป๋า', walletChips(f.wallet, (n) => set({ wallet: n }, true, { wallet: n, wgroup: 'from' }), null, 'from')));
    body.push(section('ไปกระเป๋า', walletChips(f.toWallet, (n) => set({ toWallet: n }, true, { wallet: n, wgroup: 'to' }), f.wallet, 'to')));
    const tc = categoriesFor('Transfer');
    if (tc.length > 1) body.push(section('หมวด', h('div', { class: 'chips' }, tc.map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(c === (f.category || 'โอนย้าย')), onclick: () => set({ category: c }) }, c)))));
  } else {
    const all = categoriesFor(f.type);
    if (f.category && !f.customCat && !all.includes(f.category)) all.unshift(f.category);
    const TOP = 8;
    let cats = f.showAllCats ? all : all.slice(0, TOP);
    if (!f.showAllCats && f.category && !cats.includes(f.category) && all.includes(f.category)) cats = [...cats, f.category];
    const pill = (label, ico, pressed, onclick, cls, catName) => h('button', {
      type: 'button', class: 'cat-pill' + (cls ? ' ' + cls : ''), 'data-cat': catName || null, 'aria-pressed': pressed === null ? null : String(pressed), onclick
    }, ico, h('span', null, label));
    body.push(section('หมวด', h('div', { class: 'cat-flow' },
      cats.map((c) => pill(c, catPillIcon(c), !f.customCat && c === f.category, () => {
        buzz(5);
        const nextW = f.walletTouched || f.editId ? f.wallet : walletForCategory(c, f.wallet);
        set({ category: c, subCategory: f.category === c ? f.subCategory : '', customCat: false, wallet: nextW, catBy: 'user' }, true, { cat: c, wallet: nextW !== f.wallet ? nextW : null });
      }, null, c)),
      all.length > cats.length ? pill(`ดูเพิ่ม (${all.length - cats.length})`, catPillIcon('', 'more'), null, () => set({ showAllCats: true }, true, { moreCats: TOP }), 'ghost') : null,
      f.showAllCats && all.length > TOP ? pill('ย่อลง', h('span', { class: 'ci-s' }, uiIcon('chevL', 14)), null, () => set({ showAllCats: false }), 'ghost') : null,
      pill('หมวดใหม่', catPillIcon('', 'plus'), !!f.customCat, () => set({ customCat: true, category: '', catBy: 'user' }, true, { panel: '#custom-cat-in' }), 'ghost')),
    f.customCat ? h('input', { class: 'input', id: 'custom-cat-in', type: 'text', placeholder: 'พิมพ์ชื่อหมวดใหม่', value: f.category, oninput: (e) => { f.category = e.target.value; } }) : null));
    body.push(section(f.type === 'Income' ? 'เข้ากระเป๋า' : 'จ่ายจากกระเป๋า',
      f.legacy && !f.wallet ? h('p', { class: 'hint' }, 'ประวัติเดิมไม่มีข้อมูลกระเป๋า เลือกได้ถ้าจำได้') : null,
      walletChips(f.wallet, (n) => set({ wallet: n, walletTouched: true }, true, { wallet: n, wgroup: 'main' }), null, 'main')));
  }

  if (f.category === RENT_CATEGORY) {
    body.push(h('div', { class: 'field' }, h('label', { for: 'rent-month', class: 'lbl' }, 'เป็นค่าห้องของเดือน'),
      h('input', { class: 'input', id: 'rent-month', type: 'month', value: f.rentForMonth, onchange: (e) => { f.rentForMonth = e.target.value; } })));
  }

  const sugBox = h('div', { class: 'note-sugs chips scroll', role: 'group', 'aria-label': 'โน้ตที่เคยจด' });
  const noteIn = h('input', {
    class: 'input', id: 'note', type: 'text', maxlength: '120', enterkeyhint: 'done', autocomplete: 'off',
    placeholder: 'เช่น ข้าวมันไก่ หน้ามอ', value: f.note,
    oninput: (e) => { f.note = e.target.value; f.noteBy = 'user'; f.guessKey = null; noteToCategory(f); fillNoteSugs(sugBox, f, noteIn); }
  });
  fillNoteSugs(sugBox, f, noteIn);
  noteIn.addEventListener('focus', () => { if (f.noteBy === 'guess') try { noteIn.select(); } catch (e) { /* ignore */ } });
  noteIn.addEventListener('beforeinput', (e) => { if (f.noteBy === 'guess' && /^insert/.test(e.inputType)) noteIn.value = ''; });
  const canKeep = !f.editId && f.type !== 'Transfer' && f.category.trim();
  body.push(h('div', { class: 'field' }, h('label', { for: 'note', class: 'lbl' }, 'โน้ต (ไม่ใส่ก็ได้)'), noteIn,
    h('p', { class: 'note-cat', id: 'note-cat', hidden: f.catBy !== 'note' }, f.catBy === 'note' ? noteCatText(f) : ''), sugBox,
    canKeep ? h('button', { type: 'button', class: 'keep-preset', onclick: () => keepAsPreset(f) }, uiIcon('plus', 14), 'เก็บเป็นปุ่มจดเร็ว') : null));

  // Progressive Disclosure: + ตัวเลือกเสริม
  if (f.type !== 'Transfer') {
    const subOn = !!(f.showSub || f.subCategory);
    const hasExtra = subOn || f.split || f.topup || f.showExtras;
    if (!hasExtra) {
      body.push(h('button', {
        type: 'button', class: 'keep-preset',
        onclick: () => { buzz(5); set({ showExtras: true }); }
      }, uiIcon('plus', 14), 'ตัวเลือกเสริม (หมวดย่อย / หาร / ดึงจากกระเป๋าอื่น)'));
    } else {
      const opt = (label, on, patch, panelSel) => h('button', {
        type: 'button', class: 'chip opt', 'aria-pressed': String(!!on),
        onclick: () => set(patch, true, !on && panelSel ? { panel: panelSel } : null)
      }, label);
      const opts = [opt('หมวดย่อย', subOn, { showSub: !subOn }, '#box-sub')];
      if (f.type === 'Expense') {
        opts.push(opt('หารกับเพื่อน', f.split, { split: !f.split, myShare: !f.split && !f.myShare ? String(Math.round(Number(f.amount || 0) / 2 * 100) / 100) : f.myShare }, '#box-split'));
        if (!f.editId) opts.push(opt('ดึงจากกระเป๋าอื่น', f.topup, { topup: !f.topup }, '#box-topup'));
      }
      body.push(section('ตัวเลือกเสริม', h('div', { class: 'chips' }, opts)));
      if (subOn) {
        const subs = (S.boot.subCategories || []).filter((s) => s.type === f.type && s.category === f.category).map((s) => s.subCategory);
        body.push(h('div', { class: 'field sub-box', id: 'box-sub' }, h('label', { for: 'sub', class: 'lbl' }, 'หมวดย่อย'),
          subs.length ? h('div', { class: 'chips' }, subs.map((s) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(s === f.subCategory), onclick: () => set({ subCategory: s === f.subCategory ? '' : s }) }, s))) : null,
          h('input', { class: 'input', id: 'sub', type: 'text', placeholder: 'หรือพิมพ์เอง', value: f.subCategory, oninput: (e) => { f.subCategory = e.target.value; } })));
      }
      if (f.type === 'Expense' && f.split) {
        const amt = Number(f.amount || 0);
        body.push(h('div', { class: 'field sub-box', id: 'box-split' }, h('label', { for: 'share', class: 'lbl' }, 'ส่วนของฉัน (บาท)'),
          amt > 0 ? h('div', { class: 'chips' }, [2, 3, 4].map((n) => {
            const v = String(Math.round(amt / n * 100) / 100);
            return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(f.myShare === v), onclick: () => set({ myShare: v }) }, `หาร ${n} = ${money(v)}`);
          })) : null,
          h('input', { class: 'input num', id: 'share', type: 'number', inputmode: 'decimal', step: '0.01', value: f.myShare, oninput: (e) => { f.myShare = e.target.value; } })));
      }
      if (f.type === 'Expense' && f.topup && !f.editId) {
        body.push(h('div', { class: 'field sub-box', id: 'box-topup' }, h('span', { class: 'lbl' }, 'ดึงเงินมาจาก'),
          walletChips(f.topupFrom, (n) => set({ topupFrom: n }, true, { wallet: n, wgroup: 'topup' }), f.wallet, 'topup'),
          h('label', { for: 'topup', class: 'lbl' }, 'ยอดที่ถูกเติม (บาท)'),
          h('input', { class: 'input num', id: 'topup', type: 'number', inputmode: 'decimal', step: '0.01', value: f.topupAmount, oninput: (e) => { f.topupAmount = e.target.value; } })));
      }
    }
  }
  if (f.editId) body.push(h('button', { type: 'button', class: 'btn danger', onclick: deleteEntry }, 'ลบรายการนี้'));

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
  const keypad = h('div', { class: 'keypad' },
    keys.map((k) => h('button', { type: 'button', 'aria-label': k === 'del' ? 'ลบตัวเลข' : null, onclick: () => keyPress(k) }, k === 'del' ? uiIcon('backspace', 21) : k)),
    h('button', { type: 'button', class: 'save', id: 'entry-save', onclick: submitEntry }, 'บันทึก'));

  const btnClose = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ปิด', onclick: () => closeSheet({ burst: true }) }, uiIcon('close', 20));
  const sheet = $('#sheet');
  sheet.dataset.type = f.type;
  sheet.classList.remove('typing');
  sheet.replaceChildren(
    h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }),
    h('div', { class: 'sheet-head' }, btnClose, seg),
    h('div', { id: 'amount-display', class: 'amount-display num', 'aria-live': 'polite' }),
    h('div', { class: 'sheet-ctx' }, sheetCtx(f)),
    h('div', { class: 'sheet-scroll' }, body),
    keypad);
  updateAmount(fx.preset ? 'preset' : false);
}

// ------------------------------------------------------------ Preset Manager
const PM_TYPES = [['Expense', 'รายจ่าย'], ['Income', 'รายรับ']];
const blankPresetForm = () => ({ label: '', type: 'Expense', category: '', amount: '', wallet: '' });
const focusPresetLabel = () => setTimeout(() => { const el = $('#pm-label'); if (el) el.focus(); }, 30);

function openPresetManager(start) {
  if (!S.boot) return;
  S.pm = { edit: start === 'new' ? -1 : null, form: start === 'new' ? blankPresetForm() : null, confirmDel: null };
  S.sheetMode = 'presets';
  const s = $('#sheet');
  if (sheetOpen()) { renderPresetManager(); s.querySelector('.sheet-scroll').scrollTop = 0; return; }
  showSheet();
  renderPresetManager();
}

function renderPresetManager() {
  const s = $('#sheet'), pm = S.pm, list = presetList();
  const y = s.querySelector('.sheet-scroll') ? s.querySelector('.sheet-scroll').scrollTop : 0;
  const head = h('div', { class: 'sheet-head pm-head' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'ปิด', onclick: () => closeSheet({ burst: true }) }, uiIcon('close', 20)),
    h('h2', { class: 'pm-title' }, 'ปุ่มจดเร็ว'),
    h('span', { class: 'pm-count num' }, `${list.length}/40`));
  const body = [];
  if (pm.form) body.push(presetForm(pm, list));
  body.push(h('p', { class: 'hint pm-hint' }, list.length > 1 ? 'ลากที่ ⋮⋮ เพื่อเรียงลำดับ' : 'ปุ่มจดเร็วจะขึ้นในหน้าภาพรวมและหน้าจด'));
  body.push(h('ul', { class: 'pm-list', 'aria-label': 'ปุ่มจดเร็ว' }, list.map((p, i) => presetRow(p, i, list))));
  if (!pm.form && list.length < 40) body.push(h('button', { type: 'button', class: 'btn ghost', onclick: () => { buzz(5); pm.edit = -1; pm.form = blankPresetForm(); renderPresetManager(); focusPresetLabel(); } }, uiIcon('plus', 16), 'เพิ่มปุ่มจดเร็ว'));
  s.dataset.type = 'Expense'; s.classList.remove('typing');
  s.replaceChildren(h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }), head, h('div', { class: 'sheet-scroll pm-scroll' }, body));
  s.querySelector('.sheet-scroll').scrollTop = y;
}

function presetRow(p, i, list) {
  const pm = S.pm, pk = presetIcon(p);
  const meta = (p.amount ? (p.type === 'Income' ? '+฿' : '฿') + money(p.amount) + ' · ' : '') + p.category + (p.wallet ? ' · ' + p.wallet : '');
  const del = h('button', {
    type: 'button', class: 'pm-del' + (pm.confirmDel === i ? ' confirm' : ''), 'aria-label': 'ลบปุ่ม ' + p.label,
    onclick: () => {
      buzz(6);
      if (pm.confirmDel !== i) { pm.confirmDel = i; renderPresetManager(); return; }
      pm.confirmDel = null;
      savePresetList(list.filter((_, j) => j !== i), `ลบ "${p.label}" แล้ว`);
    }
  }, pm.confirmDel === i ? 'ลบ?' : uiIcon('trash', 18));
  const handle = h('button', { type: 'button', class: 'pm-handle', 'aria-label': `ย้าย ${p.label}` }, '⋮⋮');
  handle.addEventListener('pointerdown', (e) => pmDragStart(e, handle, i));
  handle.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!d || i + d < 0 || i + d >= list.length) return;
    e.preventDefault();
    const next = list.slice(); const [m] = next.splice(i, 1); next.splice(i + d, 0, m);
    savePresetList(next).then(() => { const hs = document.querySelectorAll('.pm-handle'); if (hs[i + d]) hs[i + d].focus(); });
  });
  return h('li', { class: 'pm-row', 'data-i': i },
    handle,
    h('span', { class: 'pm-ic', 'aria-hidden': 'true' }, pk ? svgIcon(pk, 17) : catInitial(p.category)),
    h('div', { class: 'pm-txt' }, h('b', null, p.label), h('span', { class: 'num' }, meta)),
    h('button', {
      type: 'button', class: 'pm-edit', 'aria-label': 'แก้ปุ่ม ' + p.label,
      onclick: () => {
        buzz(5); pm.edit = i; pm.confirmDel = null;
        pm.form = { label: p.label, type: p.type, category: p.category, amount: p.amount ? String(p.amount) : '', wallet: p.wallet || '', subCategory: p.subCategory || '' };
        renderPresetManager(); focusPresetLabel();
      }
    }, uiIcon('edit', 17)),
    del);
}

function presetForm(pm, list) {
  const f = pm.form;
  const field = (label, el) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), el);
  const cats = [...new Set([f.category, ...categoriesFor(f.type)].filter(Boolean))];
  const typeSeg = h('div', { class: 'pm-seg', role: 'group', 'aria-label': 'ประเภท' }, PM_TYPES.map(([t, th]) => h('button', {
    type: 'button', 'aria-pressed': String(f.type === t), onclick: () => { f.type = t; if (!categoriesFor(t).includes(f.category)) f.category = ''; renderPresetManager(); }
  }, th)));
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const save = () => {
    const p = normPreset({ ...f });
    const bad = !p.label ? 'ใส่ชื่อปุ่มก่อน' : !p.category ? 'เลือกหมวดก่อน' : (f.amount && !(Number(f.amount) > 0)) ? 'จำนวนเงินไม่ถูกต้อง' : '';
    if (bad) { err.textContent = bad; err.hidden = false; return; }
    const next = list.slice();
    if (pm.edit >= 0) next[pm.edit] = p; else next.push(p);
    pm.form = null; pm.edit = null;
    buzz(8);
    savePresetList(next, `บันทึก "${p.label}" แล้ว`);
  };
  return h('div', { class: 'card stack' },
    h('h3', { style: 'margin:0' }, pm.edit >= 0 ? 'แก้ปุ่มจดเร็ว' : 'ปุ่มจดเร็วใหม่'),
    field('ชื่อปุ่ม', h('input', { class: 'input', id: 'pm-label', type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'เช่น ข้าวมันไก่, วิน', value: f.label, oninput: (e) => { f.label = e.target.value; } })),
    typeSeg,
    field('หมวด', h('select', { class: 'input', onchange: (e) => { f.category = e.target.value; } },
      h('option', { value: '' }, '— เลือกหมวด —'), cats.map((c) => h('option', { value: c, selected: c === f.category ? '' : null }, c)))),
    h('div', { class: 'pm-two' },
      field('จำนวนเงิน', h('input', { class: 'input num', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'เช่น 45', value: f.amount, oninput: (e) => { f.amount = e.target.value.replace(/[^0-9.]/g, ''); } })),
      field('กระเป๋า', h('select', { class: 'input', onchange: (e) => { f.wallet = e.target.value; } },
        h('option', { value: '' }, 'ตามหมวด/ล่าสุด'), walletNames().map((n) => h('option', { value: n, selected: n === f.wallet ? '' : null }, n))))),
    err,
    h('div', { class: 'pm-actions' },
      h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { pm.form = null; pm.edit = null; renderPresetManager(); } }, 'ยกเลิก'),
      h('button', { type: 'button', class: 'btn sm', onclick: save }, 'บันทึกปุ่ม')));
}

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
  let to = from, dy = 0, raf = 0, lastY = y0;
  row.classList.add('lift'); ul.classList.add('dragging'); buzz(10);
  const paint = () => {
    raf = 0;
    dy = lastY - y0 + (scroller.scrollTop - s0);
    row.style.transform = `translate3d(0, ${dy}px, 0) scale(1.03)`;
    const center = tops[from] + hgt[from] / 2 + dy;
    let t = 0, best = Infinity;
    for (let i = 0; i < rows.length; i++) { const dd = Math.abs(center - (tops[i] + hgt[i] / 2)); if (dd < best) { best = dd; t = i; } }
    if (t !== to) { to = t; buzz(4); }
    rows.forEach((r, i) => {
      if (i === from) return;
      const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
      r.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
    });
    if (lastY < sr.top + 48) { scroller.scrollTop -= 8; raf = raf || requestAnimationFrame(paint); }
    else if (lastY > sr.bottom - 48) { scroller.scrollTop += 8; raf = raf || requestAnimationFrame(paint); }
  };
  const move = (ev) => { lastY = ev.clientY; if (!raf) raf = requestAnimationFrame(paint); };
  const end = () => {
    handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end);
    cancelAnimationFrame(raf);
    const target = tops[to] - tops[from] + (to > from ? hgt[to] - hgt[from] : 0);
    const finish = () => {
      ul.classList.remove('dragging'); rows.forEach((r) => { r.style.transform = ''; }); row.classList.remove('lift');
      if (to !== from) { const next = presetList().slice(); const [m] = next.splice(from, 1); next.splice(to, 0, m); savePresetList(next); }
    };
    if (reduceMotion() || !row.animate) { finish(); return; }
    let done = false;
    const endAnim = () => { if (done) return; done = true; finish(); };
    const anim = row.animate([{ transform: row.style.transform || 'none' }, { transform: `translate3d(0, ${target}px, 0) scale(.99)`, offset: 0.7 }, { transform: `translate3d(0, ${target}px, 0) scale(1)` }],
      { duration: 220, easing: 'cubic-bezier(.2, 0, 0, 1)' });
    anim.onfinish = anim.oncancel = endAnim;
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}
