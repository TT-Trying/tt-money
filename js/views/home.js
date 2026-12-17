'use strict';
/* TT Money v3 — Home View (Option C: Celestial Horizon + 3 Lenses + Folio Sheet) */

const PLANET_COLOR = { mercury: '#B9B4AE', venus: '#F1D79C', earth: '#5B9BEA', mars: '#E7836B', jupiter: '#D9AE80', saturn: '#E3C98F' };
const DOW_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const bkkTime = (d) => { try { return d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) { return hhmm(d); } };
const thDate = (d) => `${d.getDate()} ${TH_MONTHS[d.getMonth()]}`;
const daysFrom = (now, d) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);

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

function dayTag(now) {
  const d = todayDay(now);
  return h('button', {
    type: 'button', class: 'day-tag' + (d.special ? ' special' : ''),
    'aria-label': `วันนี้: ${d.name} แตะเพื่อดูเกร็ดของวันนี้`,
    onclick: (e) => { e.stopPropagation(); buzz(6); dayFly(new Date()); toast(d.note); }
  }, h('span', { class: 'dt-emo', 'aria-hidden': 'true' }, d.emoji), d.name);
}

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

function orrerySvg(hel) {
  const R = { mercury: 13, venus: 21, earth: 30, mars: 40, jupiter: 53, saturn: 66 };
  const SZ = { mercury: 2.2, venus: 3.2, earth: 3.4, mars: 2.8, jupiter: 5, saturn: 4.4 };
  let orbits = '', dots = '';
  for (const k of Object.keys(R)) {
    const th = -hel[k].lon * Math.PI / 180;
    const x = (75 + R[k] * Math.cos(th)).toFixed(1), y = (75 + R[k] * Math.sin(th)).toFixed(1);
    orbits += `<circle cx="75" cy="75" r="${R[k]}"/>`;
    dots += (k === 'saturn' ? `<ellipse cx="${x}" cy="${y}" rx="8" ry="2.2" fill="none" stroke="${PLANET_COLOR.saturn}" stroke-width="1.1" transform="rotate(-18 ${x} ${y})"/>` : '')
      + `<circle cx="${x}" cy="${y}" r="${SZ[k]}" fill="${PLANET_COLOR[k]}"/>`;
  }
  const el = document.createElement('div');
  el.className = 'orrery';
  el.innerHTML = `<svg viewBox="0 0 150 150" width="112" height="112" aria-hidden="true"><circle cx="75" cy="75" r="7" fill="#FFB347"/><circle cx="75" cy="75" r="11" fill="#FFB347" opacity=".25"/><g fill="none" class="orb">${orbits}</g>${dots}</svg>`;
  return el;
}

// ------------------------------------------------------------ Horizon Lenses
function setHomeLens(lens) {
  if (S.homeLens === lens) return;
  buzz(5);
  S.homeLens = lens;
  render();
}

function budgetLens(ws, avail) {
  const d = dailyBudget(ws, avail);
  const pct = d.empty ? 0 : Math.round(d.frac * 100);
  const arcLen = 251.3;
  const offset = (arcLen * (1 - pct / 100)).toFixed(1);
  const stroke = d.empty || d.left < 0 ? 'var(--coral)' : d.frac <= 0.2 ? 'var(--amber)' : 'var(--gold)';

  const svgGauge = h('div', { class: 'dial-svg-wrap' });
  svgGauge.innerHTML = `<svg class="dial-svg" viewBox="0 0 200 112" width="214" height="116" aria-hidden="true">
    <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="9" stroke-linecap="round"/>
    <path class="dial-arc-fill" d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="${stroke}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${arcLen}" stroke-dashoffset="${offset}"/>
  </svg>`;

  let valNode;
  if (d.empty) {
    valNode = h('div', { class: 'dial-val' },
      h('div', { class: 'dial-lbl' }, d.billsOnly ? 'พอแค่จ่ายบิล' : 'เงินที่ใช้ได้หมดแล้ว'),
      h('div', { class: 'dial-num num' }, h('small', null, '฿'), '0'),
      h('div', { class: 'dial-sub' }, `อีก ${d.daysLeft} วันสิ้นเดือน`));
  } else {
    valNode = h('div', { class: 'dial-val' },
      h('div', { class: 'dial-lbl' }, d.left >= 0 ? `วันนี้ใช้ได้อีก (${pct}%)` : 'วันนี้ใช้เกินงบ'),
      h('div', { class: 'dial-num num bal' }, h('small', null, '฿'), d.left >= 0 ? tw('dleft', d.left, null, true) : tw('dover', Math.abs(d.left))),
      h('div', { class: 'dial-sub num' }, 'จ่ายแล้ว ', h('span', { class: 'bal' }, money(d.spent)), ' / ', h('span', { class: 'bal' }, money(d.perDay)), ` · อีก ${d.daysLeft} วัน`));
  }

  return h('div', { class: 'dial-stage', 'data-flash': '' },
    svgGauge,
    valNode,
    d.reserve > 0 ? h('button', {
      type: 'button', class: 'h-res',
      onclick: (e) => { e.stopPropagation(); setHomeLens('forecast'); }
    }, `กันบิลประจำ ${d.nBills} รายการ · `, h('span', { class: 'bal num' }, money(d.reserve)), uiIcon('chevR', 13)) : null);
}

function billStatus(r) {
  if (r.paid) return [r.sign < 0 ? 'จ่ายแล้ว' : 'เข้าแล้ว', 'done'];
  const d = r.daysUntil;
  if (d === 0) return ['วันนี้', 'soon'];
  if (d === 1) return ['พรุ่งนี้', 'soon'];
  if (d > 1) return [`อีก ${d} วัน`, d <= 3 ? 'soon' : ''];
  return [r.sign < 0 ? `เลยมา ${-d} วัน` : `รอเข้า (${-d} วัน)`, 'late'];
}

function billRow(r) {
  const [st, stCls] = billStatus(r);
  const hue = r.type === 'Transfer' ? null : catHue(r.cat);
  const key = r.type === 'Transfer' ? 'transfer' : catIconKey(r.cat);
  const ico = h('span', { class: 'tl-ico ' + r.type.toLowerCase(), 'aria-hidden': 'true', style: hue === null ? null : `--h:${hue}` });
  if (key) ico.append(svgIcon(key, 15)); else ico.append(catInitial(r.cat));
  const sub = [`ราววันที่ ${r.dom}`, `เจอ ${r.months} เดือน`];
  if (r.conf < INS_TRUST) sub.push('ยังไม่นับในงบ');
  const kids = [
    ico,
    h('span', { class: 'fb-t1' }, r.name),
    h('span', { class: 'fb-t2' }, sub.join(' · ')),
    h('span', { class: 'fb-r' },
      h('span', { class: 'fb-a num bal ' + (r.sign > 0 ? 'pos' : '') }, (r.sign > 0 ? '+' : '') + money(r.paid ? r.paid.amount : r.amount)),
      h('span', { class: 'fb-st ' + stCls }, st))
  ];
  const nb = h('button', {
    type: 'button', class: 'fb-x', 'aria-label': `${r.name} ไม่ใช่รายการประจำ`, title: 'ไม่ใช่รายการประจำ',
    onclick: (e) => { e.stopPropagation(); buzz(6); setNotBill(r.key, true); toast(`ไม่นับ ${r.name} เป็นรายการประจำแล้ว`, { label: 'เอาคืน', fn: () => setNotBill(r.key, false) }); }
  }, uiIcon('close', 14));
  if (!r.paid && r.type !== 'Transfer') {
    return h('li', { class: 'fb-li' }, h('button', {
      type: 'button', class: 'fb-row',
      onclick: (e) => { e.stopPropagation(); buzz(6); openEntry(null, { preset: { type: r.type, category: r.cat, label: r.note, amount: r.amount, wallet: r.wallet }, plain: true }); }
    }, kids), nb);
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

function forecastLens(avail) {
  const f = insightData(avail);
  const now = new Date();
  const monthName = TH_MONTHS_FULL[now.getMonth()];
  if (!f || f.learning) {
    const days = f ? f.days : 0;
    return h('div', { class: 'fc-horizon' },
      h('div', { class: 'fc-h-top' }, h('span', null, `คาดการณ์สิ้น${monthName}`), h('span', { class: 'fc-chip' }, 'กำลังเรียนรู้')),
      h('p', { class: 'fc-foot' }, `จดมาแล้ว ${days} วัน ขออีกสัก ${Math.max(1, INS_MIN_DAYS - days)} วัน จะเริ่มคาดการณ์สิ้นเดือนได้`));
  }
  const acc = f.tune.err === null ? 'กำลังเรียนรู้' : f.tune.err > 0.5 ? 'เดาหยาบ ๆ' : `แม่น ±${Math.max(1, Math.round(f.tune.err * 100))}%`;
  const neg = f.end < 0;
  return h('div', { class: 'fc-horizon' },
    h('div', { class: 'fc-h-top' },
      h('span', { style: 'font-size:12px;color:var(--horizon-muted)' }, `คาดการณ์สิ้น${monthName} · ${neg ? 'อาจขาด' : 'น่าจะเหลือ'}`),
      h('span', { class: 'fc-chip' + (f.tune.err !== null && f.tune.err <= 0.5 ? ' ok' : '') }, acc)),
    h('div', { class: 'fc-big num' + (neg ? ' neg' : '') }, h('small', null, '฿'), tw('fcend', Math.abs(f.end), 'bal')),
    h('div', { class: 'fc-flow-grid num' },
      h('div', null, h('span', null, 'ใช้ได้ตอนนี้'), h('b', { class: 'bal' }, money(f.avail))),
      h('div', null, h('span', null, `บิลรอ (${f.bills.length})`), h('b', { class: 'bal', style: 'color:var(--coral)' }, '−' + money(f.billsSum))),
      h('div', null, h('span', null, `อีก ${f.daysLeft} วัน`), h('b', { class: 'bal', style: 'color:var(--gold)' }, '~' + money(f.perDay) + '/วัน'))),
    f.days >= 28 ? h('div', { class: 'fc-week', 'aria-label': 'วันที่มักใช้เงินเยอะ' },
      f.fit.f.map((v, k) => {
        const mx = Math.max(...f.fit.f, 1);
        return h('span', { class: 'fc-wd' + (k === now.getDay() ? ' is-today' : '') },
          h('i', { style: `--v:${Math.max(0.1, v / mx).toFixed(3)}` }),
          h('b', null, DOW_SHORT[k]));
      })) : null,
    f.rec.length ? h('ul', { class: 'fc-bills' }, f.rec.map(billRow)) : null,
    f.hidden && f.hidden.length ? h('div', { class: 'fc-hidden' }, h('span', null, 'ซ่อนอยู่:'),
      f.hidden.map((x) => h('button', { type: 'button', class: 'chip', onclick: (e) => { e.stopPropagation(); buzz(6); setNotBill(x.key, false); } }, x.name, ' ↺'))) : null);
}

function skyLens(now) {
  const t = skyTonight(now);
  const seen = t.planets.filter((p) => p.when);
  const tide = tideInfo(now);
  const tideGraph = h('div', { class: 'tide-graph' });
  tideGraph.innerHTML = tideSvg(tide);
  const wishBtn = h('button', {
    type: 'button', class: 'sky-wish', 'aria-label': 'ปล่อยดาวตกบนท้องฟ้า',
    onclick: (e) => {
      e.stopPropagation();
      buzz(6);
      meteor();
      springEl(e.currentTarget, [{ transform: 'scale(.9)' }, { transform: 'scale(1.06)', offset: 0.5 }, { transform: 'scale(1)' }], 260);
    }
  }, h('span', { 'aria-hidden': 'true' }, '✦'), 'ปล่อยดาวตก');

  return h('div', { class: 'sky-horizon-card' },
    h('div', { class: 'fc-h-top' },
      h('div', { style: 'display:flex;align-items:center;gap:10px;' },
        orrerySvg(t.helio),
        h('div', null,
          h('div', { style: 'font-weight:700;color:var(--gold);font-size:14px;' }, moonText(now)),
          h('div', { style: 'color:var(--horizon-muted);font-size:12px;' }, `อาทิตย์ ${bkkTime(t.sun.rise)}–${bkkTime(t.sun.set)} · ${t.solarTerm.dlText}`),
          h('div', { style: 'color:var(--horizon-muted);font-size:12px;' }, seen.length ? `เห็น ${seen.map((p) => p.th).join(', ')}` : 'คืนนี้ดาวเคราะห์ใกล้ดวงอาทิตย์'))),
      wishBtn),
    h('div', { class: 'sky-h-grid' },
      h('div', { class: 'sky-h-row' }, h('span', { class: 'sky-h-k' }, 'กลุ่มดาว'), h('span', null, `${t.constellation.th} · ${t.constellation.where}`)),
      h('div', { class: 'sky-h-row' }, h('span', { class: 'sky-h-k' }, 'น้ำทะเล'), h('div', null, `${tide.state} (${tide.kind})`, tideGraph)),
      h('div', { class: 'sky-h-row' }, h('span', { class: 'sky-h-k' }, 'สีวันนี้'), h('span', null, `${t.pigment.th} (${t.pigment.en})`))));
}

// ------------------------------------------------------------ Folio Sheet Sections
function commandStamps() {
  const list = presetList().filter((p) => p.type !== 'Transfer');
  const stamps = list.map((p) => {
    const pk = presetIcon(p);
    const hue = catHue(p.category || p.label);
    return h('button', {
      type: 'button', class: 'cmd-stamp',
      onclick: () => { buzz(6); openEntry(null, { preset: p, plain: true }); }
    },
    h('span', { class: 'ci-s', style: `--h:${hue}` }, pk ? svgIcon(pk, 14) : catInitial(p.label)),
    h('b', null, p.label),
    h('small', { class: 'num' }, p.amount ? (p.type === 'Income' ? '+' : '') + '฿' + money(p.amount) : p.category));
  });
  stamps.push(h('button', {
    type: 'button', class: 'cmd-stamp',
    onclick: () => { buzz(5); openPresetManager(list.length ? null : 'new'); }
  },
  h('span', { class: 'ci-s' }, uiIcon(list.length ? 'edit' : 'plus', 14)),
  h('b', null, list.length ? 'จัดการ' : 'เพิ่มปุ่ม'),
  h('small', null, 'จดเร็ว')));
  return h('div', { class: 'cmd-strip', role: 'group', 'aria-label': 'จดเร็ว' }, stamps);
}

function monthCard(sm) {
  if (!sm || !sm.month) return null;
  const [, mo] = sm.month.split('-').map(Number);
  const cats = sm.expenseByCategory || [];
  const tot = cats.reduce((s, c) => s + c.amount, 0) || 1;
  const top = cats.slice(0, 5);
  const restCats = cats.slice(5);
  const rest = round2(restCats.reduce((s, c) => s + c.amount, 0));
  const segs = top.map((c) => ({ name: c.category, amount: c.amount, hue: catHue(c.category), match: [c.category] }));
  if (rest > 0) segs.push({ name: 'อื่น ๆ', amount: rest, hue: null, match: restCats.map((c) => c.category) });
  const maxAmt = segs.reduce((m, s) => Math.max(m, s.amount), 0) || 1;
  const monthName = TH_MONTHS_FULL[mo - 1];

  const eyeText = h('span', null, `${monthName} · ใช้ไป`);
  const fDot = h('span', { class: 'm-fdot', hidden: true, 'aria-hidden': 'true' });
  const clearBtn = h('button', { type: 'button', class: 'm-clear', hidden: true, onclick: () => focusHomeCat(null) }, 'ทั้งหมด');
  const oneAmt = h('span', { class: 'bal' }, '');
  const oneWrap = h('div', { class: 'm-big m-big-one num' }, h('small', null, '฿'), oneAmt);
  const allWrap = h('div', { class: 'm-big m-big-all num', 'data-flash': '' }, h('small', null, '฿'), tw('exp', Number(sm.expenseTotal || 0), 'bal'));

  const sec = h('section', { class: 'vellum month', 'data-month-name': monthName },
    h('div', { class: 'm-top' },
      h('div', null,
        h('div', { class: 'm-eyebrow' }, fDot, eyeText, clearBtn),
        h('div', { class: 'm-big-wrap' }, allWrap, oneWrap)),
      h('span', { class: 'm-inc-pill num', 'data-flash': '' }, 'รับ ', tw('inc', Number(sm.incomeTotal || 0), 'pos bal'))),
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
    ] : h('p', { class: 'muted' }, 'ยังไม่มีรายจ่ายเดือนนี้'));
  sec._refs = { eyeText, fDot, clearBtn, oneAmt, oneWrap, tot, monthName };
  return sec;
}

function focusHomeCat(seg) {
  const sec = $('#v-home .vellum.month');
  const tl = $('#v-home .recent-tl');
  if (!sec || !sec._refs) return;
  const cur = sec.dataset.focus || '';
  const next = seg && seg.name !== cur ? seg : null;
  buzz(6);
  const { eyeText, fDot, clearBtn, oneAmt, tot, monthName } = sec._refs;
  sec.dataset.focus = next ? next.name : '';
  sec.classList.toggle('is-focused', !!next);
  sec.querySelectorAll('.m-pil').forEach((b) => {
    const on = !!(next && b.dataset.seg === next.name);
    b.classList.toggle('is-sel', on);
    b.setAttribute('aria-pressed', String(on));
  });
  if (next) {
    const pct = Math.round(next.amount / tot * 100);
    if (next.hue !== null) sec.style.setProperty('--fh', next.hue); else sec.style.removeProperty('--fh');
    fDot.hidden = false;
    eyeText.textContent = `${next.name} · ${pct}%`;
    clearBtn.hidden = false;
    oneAmt.textContent = money(next.amount);
  } else {
    fDot.hidden = true;
    eyeText.textContent = `${monthName} · ใช้ไป`;
    clearBtn.hidden = true;
  }
  if (!tl) return;
  const fchip = tl.querySelector('.tl-fchip');
  const noneRow = tl.querySelector('.tl-none');
  const rows = [...tl.querySelectorAll('.tl-row')];
  const matchSet = next ? new Set(next.match) : null;
  let hits = 0;
  for (const r of rows) {
    const hit = !matchSet || (r.dataset.type === 'Expense' && matchSet.has(r.dataset.cat));
    r.classList.toggle('is-dim', !hit);
    if (hit) hits++;
  }
  tl.classList.toggle('has-focus', !!next);
  if (fchip) { fchip.hidden = !next; if (next) fchip.textContent = `${next.name} ×`; }
  if (noneRow) noneRow.hidden = !(next && hits === 0 && rows.length > 0);
}

function tlItem(t) {
  const sign = t.type === 'Expense' ? '−' : t.type === 'Income' ? '+' : '';
  const cls = t.type === 'Expense' ? 'neg' : t.type === 'Income' ? 'pos' : '';
  const title = t.type === 'Transfer' ? `${t.wallet || 'ไม่ระบุ'} ไป ${t.toWallet || 'ไม่ระบุ'}` : (t.note || t.category);
  const meta = [t.type === 'Transfer' ? t.category : (t.subCategory ? `${t.category} / ${t.subCategory}` : t.category), t.source === 'legacy' ? 'ประวัติเดิม' : t.wallet];
  if (t.type === 'Expense' && share(t) !== Number(t.amount)) meta.push(`ส่วนของฉัน ${money(share(t))}`);
  const timeStr = (t.dateTime && t.source !== 'legacy') ? normDT(t.dateTime).slice(11, 16) : '';
  const status = t.queued ? 'รอส่ง' : t.pending ? 'กำลังบันทึก' : null;
  const busy = t.pending || t.queued;
  const hue = t.type === 'Transfer' ? null : catHue(t.category);
  const key = t.type === 'Transfer' ? 'transfer' : catIconKey(t.category);
  const ico = h('span', { class: 'tl-ico ' + (t.type || '').toLowerCase(), 'aria-hidden': 'true', style: hue === null ? null : `--h:${hue}` });
  if (key) ico.append(svgIcon(key, 16)); else ico.append(catInitial(t.category));
  return h('li', {
    class: 'tl-row' + (busy ? ' is-pending' : ''),
    'data-txk': txKey(t), 'data-cat': t.category || '', 'data-type': t.type || '',
    style: hue === null ? null : `--h:${hue}`
  },
  h('button', { type: 'button', class: 'tl-card', onclick: () => openEntry(t) },
    ico,
    h('span', { class: 'tl-t1' }, title),
    h('span', { class: 'tl-t2' }, status ? h('span', { class: 'pend' }, status) : null, meta.filter(Boolean).join(' · ')),
    h('span', { class: 'tl-r' },
      h('span', { class: 'tl-a num bal ' + cls }, sign + money(t.amount)),
      timeStr ? h('span', { class: 'tl-time num' }, timeStr) : null)));
}

function recentSection(items) {
  const list = (items || []).slice(0, 6);
  const fchip = h('button', { type: 'button', class: 'tl-fchip', hidden: true, onclick: () => focusHomeCat(null) });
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

// ------------------------------------------------------------ renderHome (Option C)
function renderHome() {
  const b = S.boot;
  const ws = wallets();
  const total = round2(ws.reduce((s, w) => s + Number(w.balance || 0), 0));
  const savings = round2(ws.filter((w) => w.type === 'Savings').reduce((s, w) => s + Number(w.balance || 0), 0));
  const avail = round2(total - savings);
  const notStarted = ws.every((w) => !w.opening);
  const now = new Date();

  // Living Sun & Orbits inside Horizon Deck
  const o4 = h('i', { class: 'orb o4' }), o3 = h('i', { class: 'orb o3' });
  const o2 = h('i', { class: 'orb o2' }), o1 = h('i', { class: 'orb o1' });
  const rays = h('i', { class: 'sun-rays' }), plasma = h('i', { class: 'sun-plasma' }), gran = h('i', { class: 'sun-gran' });
  orbitRefs = { o1, o2, o3, o4, rays, plasma, gran };
  applyOrbitAngles();

  const onHorizonClick = (e) => {
    if (e.target.closest('button')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.right - 36), dy = e.clientY - (r.top + 36);
    if (dx * dx + dy * dy <= 54 * 54) solarFlare(e.currentTarget);
  };

  const lensPills = h('div', { class: 'lens-pills', role: 'group', 'aria-label': 'มุมมองภาพรวม' },
    [['budget', 'งบวันนี้'], ['forecast', 'คาดการณ์'], ['sky', 'ท้องฟ้า']].map(([k, lbl]) =>
      h('button', { type: 'button', class: 'lens-btn', 'aria-pressed': String(S.homeLens === k), onclick: () => setHomeLens(k) }, lbl)));

  const lensBody = S.homeLens === 'forecast' ? forecastLens(avail) : S.homeLens === 'sky' ? skyLens(now) : budgetLens(ws, avail);

  const horizon = h('section', { class: 'sky-horizon', onclick: onHorizonClick },
    h('div', { class: 'hero-orbits', 'aria-hidden': 'true' },
      o4, o3, o2, o1,
      h('span', { class: 'hero-sun' }, h('i', { class: 'sun-aura' }), rays, plasma, h('span', { class: 'sun-core' }, gran))),
    h('div', { class: 'horizon-top-row' },
      lensPills,
      h('div', { class: 'horizon-date-wrap' },
        h('span', { class: 'horizon-date' }, `${TH_DAYS[now.getDay()]} ${now.getDate()} ${TH_MONTHS[now.getMonth()]}`),
        dayTag(now))),
    lensBody);

  const sm = b.summary || {};
  const dualTiles = h('div', { class: 'dual-tiles' },
    h('button', { type: 'button', class: 'dual-tile', onclick: () => go('wallets') },
      h('span', { class: 'dt-lbl' }, 'เงินใช้ได้ / เงินเก็บ', uiIcon('chevR', 14)),
      h('span', { class: 'dt-val num bal' }, '฿', tw('avail', avail)),
      h('span', { class: 'dt-sub num pos bal' }, 'เก็บ ฿', tw('sav', savings))),
    h('button', {
      type: 'button', class: 'dual-tile', 'aria-expanded': String(!!S.homeShowCats),
      onclick: () => { buzz(5); S.homeShowCats = !S.homeShowCats; render(); }
    },
    h('span', { class: 'dt-lbl' }, 'ใช้ไปเดือนนี้', uiIcon('chevR', 14)),
    h('span', { class: 'dt-val num bal' }, '฿', tw('exp', Number(sm.expenseTotal || 0))),
    h('span', { class: 'dt-sub num pos bal' }, 'รับ +฿', tw('inc', Number(sm.incomeTotal || 0)))));

  const folioKids = [];
  if (notStarted) folioKids.push(h('div', { class: 'notice' },
    'ยังไม่ได้ใส่ยอดตั้งต้นของกระเป๋า ยอดคงเหลือจะยังไม่ตรงกับเงินจริง',
    h('div', null, h('button', { class: 'btn sm', type: 'button', onclick: () => go('wallets') }, 'ตั้งยอดตั้งต้น'))));
  if (S.queue.length) folioKids.push(h('div', { class: 'notice' },
    `มี ${S.queue.length} รายการที่ยังไม่ได้ส่งขึ้น Google Sheet (บันทึกไว้ในเครื่องแล้ว)`,
    h('div', null, h('button', { class: 'btn sm', type: 'button', onclick: () => syncNow(false) }, 'ส่งตอนนี้'))));

  folioKids.push(commandStamps());
  folioKids.push(dualTiles);
  if (S.homeShowCats) folioKids.push(monthCard(sm));
  folioKids.push(recentSection(b.recent));

  $('#v-home').replaceChildren(horizon, h('div', { class: 'folio-sheet' }, folioKids));
}
