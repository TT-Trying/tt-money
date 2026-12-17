'use strict';
/* TT Money v3 — List View (Month Nav, 24 Solar Terms, Fuzzy Search, Daily Sparkline, Day Ledger) */

const LIST_FILTERS = [['all', 'ทั้งหมด'], ['Expense', 'รายจ่าย'], ['Income', 'รายรับ'], ['Transfer', 'โอนย้าย']];
const TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7"/></svg>';
const TX_HAY = new WeakMap();

function txMatches(t, words) {
  let hay = TX_HAY.get(t);
  if (hay === undefined) {
    hay = gsNorm([t.note, t.category, t.subCategory, t.wallet, t.toWallet, TYPE_LABEL[t.type], String(t.amount), money(t.amount)].filter(Boolean).join(' '));
    TX_HAY.set(t, hay);
  }
  return gsMatch(words, hay);
}

function txBadge(t) {
  const kind = (t.type || '').toLowerCase();
  const key = t.type === 'Transfer' ? 'transfer' : catIconKey(t.category);
  const box = h('span', { class: 'tx-ico ' + kind, 'aria-hidden': 'true', style: t.type === 'Transfer' ? null : `--h:${catHue(t.category)}` });
  if (key) box.append(svgIcon(key, 17)); else box.append(catInitial(t.category));
  return box;
}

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
      timer = setTimeout(() => { b.classList.remove('arm'); b.innerHTML = TRASH; b.setAttribute('aria-label', label); }, 3000);
      return;
    }
    deleting = true; b.disabled = true;
    clearTimeout(timer);
    li.classList.add('removing');
    setTimeout(() => deleteTx(t), reduceMotion() ? 0 : 200);
  });
  return b;
}

function txItem(t, opts) {
  const sign = t.type === 'Expense' ? '−' : t.type === 'Income' ? '+' : '';
  const cls = t.type === 'Expense' ? 'neg' : t.type === 'Income' ? 'pos' : '';
  const title = t.type === 'Transfer' ? `${t.wallet || 'ไม่ระบุ'} ไป ${t.toWallet || 'ไม่ระบุ'}` : (t.note || t.category);
  const meta = [t.type === 'Transfer' ? t.category : (t.subCategory ? `${t.category} / ${t.subCategory}` : t.category), t.source === 'legacy' ? 'ประวัติเดิม' : t.wallet];
  if (t.dateTime && t.source !== 'legacy') meta.push(normDT(t.dateTime).slice(11, 16));
  if (t.type === 'Expense' && share(t) !== Number(t.amount)) meta.push(`ส่วนของฉัน ${money(share(t))}`);
  const status = t.queued ? 'รอส่ง' : t.pending ? 'กำลังบันทึก' : null;
  const busy = t.pending || t.queued;
  const li = h('li', { class: (busy ? 'is-pending' : '') + (opts && opts.del ? ' has-del' : '') || null, 'data-txk': txKey(t) },
    h('button', { class: 'tx', type: 'button', onclick: () => openEntry(t) },
      txBadge(t),
      h('span', { class: 't1' }, title),
      h('span', { class: 'a num bal ' + cls }, sign + money(t.amount)),
      h('span', { class: 't2' }, status ? h('span', { class: 'pend' }, status) : null, meta.filter(Boolean).join(' · '))));
  if (opts && opts.del && !busy && !String(t.id || '').startsWith('tmp-')) li.append(delButton(t, li));
  return li;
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
    const y = g.d.slice(0, 4) !== String(new Date().getFullYear()) ? ' ' + g.d.slice(0, 4) : '';
    const lead = g.items.find((t) => t.type === 'Expense') || g.items[0];
    const hue = lead && lead.type !== 'Transfer' ? catHue(lead.category) : null;
    return h('section', { class: 'dream-day', id: 'day-' + g.d, style: hue === null ? null : `--h:${hue}` },
      h('div', { class: 'day-bloom' },
        h('span', { class: 'day-meta' }, h('span', { class: 'day-lbl' }, dayLabel(g.d) + y), h('span', { class: 'day-cnt num' }, `${g.items.length}`)),
        dayExp ? h('span', { class: 'day-exp num' }, 'จ่าย ', h('span', { class: 'bal' }, money(dayExp))) : null),
      h('ul', { class: 'tx-list' }, g.items.map((t) => txItem(t, { del: true }))));
  });
  return [h('div', { class: 'dream-stream' }, ...days)];
}

function dayBars(items, exp) {
  const [y, m] = S.month.split('-').map(Number);
  const dim = new Date(y, m, 0).getDate();
  const per = Array(dim + 1).fill(0);
  for (const t of items) if (t.type === 'Expense') per[Number(normDT(t.dateTime).slice(8, 10))] += share(t);
  const max = Math.max(1, ...per);
  const today = ymdOf(new Date());
  const days = Array.from({ length: dim }, (_, i) => i + 1);
  const avg = exp / Math.max(1, S.month === curMonth() ? new Date().getDate() : dim);
  return h('section', { class: 'dream-garden' },
    h('div', { class: 'db-head' },
      h('div', null, h('span', { class: 'eyebrow' }, 'ใช้ไปทั้งเดือน'), h('div', { class: 'm-big num' }, h('small', null, '฿'), tw('lexp:' + S.month, exp, 'bal'))),
      h('div', { class: 'db-meta num' }, `${items.length} รายการ`, h('br'), 'เฉลี่ย ', h('span', { class: 'bal' }, money(Math.round(avg))), '/วัน')),
    h('div', { class: 'db-bars', style: `--n:${dim}` }, days.map((d) => {
      const ymd = `${S.month}-${pad(d)}`;
      const v = per[d];
      return h('button', {
        type: 'button', class: 'db' + (ymd === today ? ' today' : '') + (v ? '' : ' zero'),
        style: `--v:${(v / max).toFixed(3)};--d:${d}`,
        'aria-label': `${d} ${TH_MONTHS[m - 1]} จ่าย ${money(v)}`,
        onclick: () => {
          const sec = document.getElementById('day-' + ymd);
          if (sec) { buzz(5); sec.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); springEl(sec, [{ transform: 'scale(.985)' }, { transform: 'scale(1)' }], 320); }
          else toast(`${d} ${TH_MONTHS[m - 1]} ไม่มีรายจ่าย`);
        }
      }, h('i'));
    })),
    h('div', { class: 'db-axis num', 'aria-hidden': 'true' }, h('span', null, '1'), h('span', null, String(Math.ceil(dim / 2))), h('span', null, String(dim))));
}

function fillSearch(box, words) {
  const scopeAll = S.searchScope === 'all';
  const months = scopeAll ? Array.from({ length: SEARCH_MONTHS }, (_, i) => shiftMonth(curMonth(), -i)) : [S.month];
  let exact = [], near = [], missing = 0;
  for (const m of months) {
    const L = deriveListFor(m);
    if (!L) { missing++; continue; }
    for (const t of L.items) {
      if (S.typeFilter !== 'all' && t.type !== S.typeFilter) continue;
      const r = txMatches(t, words);
      if (r === 0) exact.push(t); else if (r === 1) near.push(t);
    }
  }
  const useNear = !exact.length || S.searchNear;
  const items = useNear ? exact.concat(near) : exact;
  items.sort((a, z) => normDT(z.dateTime).localeCompare(normDT(a.dateTime)));
  const scope = h('div', { class: 'chips' },
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!scopeAll), onclick: () => { S.searchScope = 'month'; fillListResults(); } }, 'เฉพาะ ' + monthLabel(S.month)),
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(scopeAll), onclick: () => { S.searchScope = 'all'; loadSearchRange(); fillListResults(); } }, `ย้อนหลัง ${SEARCH_MONTHS} เดือน`));
  const exp = round2(items.filter((t) => t.type === 'Expense').reduce((s, t) => s + share(t), 0));
  const inc = round2(items.filter((t) => t.type === 'Income').reduce((s, t) => s + Number(t.amount || 0), 0));
  const summary = h('div', { class: 'card stack', style: 'padding:10px 12px;margin:8px 0;' },
    h('div', null, h('b', null, !exact.length && near.length ? `ไม่เจอตรง ๆ · ที่สะกดใกล้เคียง ${near.length} รายการ` : `พบ ${items.length} รายการ`),
      missing ? h('span', { class: 'muted' }, ` กำลังโหลดอีก ${missing} เดือน`) : null,
      exact.length && near.length ? h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!!S.searchNear),
        onclick: () => { S.searchNear = !S.searchNear; fillListResults(); } }, `รวมที่สะกดใกล้เคียง (${near.length})`) : null),
    items.length ? h('div', { class: 'num', style: 'display:flex;gap:12px;font-size:13px;' },
      exp ? h('span', null, 'จ่ายรวม ', h('b', { class: 'neg bal' }, money(exp))) : null,
      inc ? h('span', null, 'รับรวม ', h('b', { class: 'pos bal' }, money(inc))) : null) : null);
  const shown = items.slice(0, 200);
  box.replaceChildren(scope, summary,
    ...(items.length ? groupByDay(shown) : [h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('search', 22)),
      h('p', { class: 'muted' }, scopeAll ? 'ไม่เจอรายการที่ตรงกัน' : 'ไม่เจอในเดือนนี้ ลองกด "ย้อนหลัง 12 เดือน"'))]),
    items.length > shown.length ? h('p', { class: 'muted' }, 'แสดง 200 รายการล่าสุด พิมพ์คำค้นให้เจาะจงขึ้นเพื่อดูที่เหลือ') : '');
  return true;
}

function fillListResults() {
  const box = $('#list-results');
  if (!box) return true;
  const q = (S.q || '').trim().toLowerCase();
  if (q) return fillSearch(box, gsWords(q));
  S.list = deriveListFor(S.month);
  if (!S.list) {
    if (S.listErr[S.month]) {
      box.replaceChildren(h('div', { class: 'card stack' }, h('p', { class: 'err' }, S.listErr[S.month]),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { delete S.listErr[S.month]; render(); loadList(S.month); } }, 'ลองใหม่')));
      return true;
    }
    box.replaceChildren(...skeleton('list'));
    return false;
  }
  const allItems = S.list.items;
  if (!allItems.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('ledger', 22)), h('p', { class: 'muted' }, 'ไม่มีรายการในเดือนนี้')));
    return true;
  }
  const items = S.typeFilter === 'all' ? allItems : allItems.filter((t) => t.type === S.typeFilter);
  if (!items.length) {
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'empty-ico' }, uiIcon('ledger', 22)),
      h('p', { class: 'muted' }, `ไม่มีรายการประเภท${TYPE_LABEL[S.typeFilter] || ''}ในเดือนนี้`)));
    return true;
  }
  const exp = round2(allItems.filter((t) => t.type === 'Expense').reduce((s, t) => s + share(t), 0));
  const nodes = groupByDay(items);
  if (S.typeFilter === 'all' || S.typeFilter === 'Expense') nodes.unshift(dayBars(allItems, exp));
  box.replaceChildren(...nodes);
  return true;
}

function renderList() {
  const el = $('#v-list');
  const [yy, mm] = S.month.split('-').map(Number);
  const head = h('header', { class: 'v-head month-nav' },
    h('div', null, h('div', { class: 'eyebrow' }, 'รายการ · ' + yy), h('strong', { class: 'v-title' }, TH_MONTHS_FULL[mm - 1])),
    h('div', { class: 'mn-btns' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'เดือนก่อน', onclick: () => moveMonth(-1) }, uiIcon('chevL', 20)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'เดือนถัดไป', onclick: () => moveMonth(1) }, uiIcon('chevR', 20))));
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
  const input = h('input', {
    class: 'search-in', id: 'search', type: 'search', enterkeyhint: 'search', autocomplete: 'off',
    placeholder: 'ค้นหา เช่น grab, กาแฟ, 55', value: S.q || '', 'aria-label': 'ค้นหารายการ'
  });
  const clear = h('button', { type: 'button', class: 'search-x', 'aria-label': 'ล้างคำค้น', hidden: !S.q }, uiIcon('close', 16));
  input.addEventListener('input', () => { S.q = input.value; clear.hidden = !S.q; fillListResults(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  clear.addEventListener('click', () => { S.q = ''; input.value = ''; clear.hidden = true; fillListResults(); input.focus(); });
  const bar = h('div', { class: 'search' }, h('span', { class: 'search-ico', 'aria-hidden': 'true' }, uiIcon('search', 18)), input, clear);
  const filters = h('div', { class: 'type-filters', role: 'group', 'aria-label': 'กรองตามประเภท' },
    LIST_FILTERS.map(([k, lbl]) => h('button', {
      type: 'button', class: 'tf-chip', 'aria-pressed': String(S.typeFilter === k),
      onclick: () => {
        if (S.typeFilter === k) return;
        buzz(5); S.typeFilter = k;
        filters.querySelectorAll('.tf-chip').forEach((b, idx) => b.setAttribute('aria-pressed', String(LIST_FILTERS[idx][0] === k)));
        S.viewKey = S.viewKey || {};
        S.viewKey.list = S.lastKey = viewSig('list');
        fillListResults();
      }
    }, lbl)));
  el.replaceChildren(head, solarStrip, bar, filters, h('div', { id: 'list-results', class: 'list-results' }));
  return fillListResults();
}
