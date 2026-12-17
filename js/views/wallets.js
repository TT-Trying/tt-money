'use strict';
/* TT Money v3 — Wallets View (Spacetime Gravity Well, Inline Quick Reconcile, Card Flip & bhWarp) */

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
      depth: 5 + 25 * Math.sqrt(m), r: 3.6 + 5.2 * Math.sqrt(m)
    };
  });
  const sig = n > 4 ? 22 : 28;
  const dipAt = (x) => {
    let d = 0;
    for (const nd of nodes) { const dx = x - nd.x; d += nd.depth * Math.exp(-(dx * dx) / (2 * sig * sig)); }
    return d;
  };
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
    let pull = 0;
    for (const nd of nodes) { const dx = nd.x - gx; pull += dx * nd.m * 0.28 * Math.exp(-(dx * dx) / (2 * 48 * 48)); }
    const yTop = 6, yMid = 20 + dipAt(gx) * 0.65, yBot = 36 + dipAt(gx) * 1.05;
    verts += `<path d="M${gx} ${yTop}Q${(gx + pull).toFixed(1)} ${yMid.toFixed(1)} ${(gx + pull * 1.4).toFixed(1)} ${yBot.toFixed(1)}" class="gw-vert"/>`;
  }
  nodes.forEach((nd) => {
    const cy = 20 + dipAt(nd.x) - nd.r * 0.35;
    const col = `hsl(${nd.hue} 74% 62%)`, glow = `hsl(${nd.hue} 80% 66%)`;
    const ring = (nd.idx === heavyIdx && nd.m > 0.25)
      ? `<ellipse cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(nd.r * 2.15).toFixed(1)}" ry="${(nd.r * 0.56).toFixed(1)}" transform="rotate(-14 ${nd.x.toFixed(1)} ${cy.toFixed(1)})" fill="none" stroke="var(--gold)" stroke-width="1.1" stroke-opacity=".75"/>`
      : '';
    orbs += `<g class="gw-orb" data-wi="${nd.idx}"><circle cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(nd.r * 2.1).toFixed(1)}" fill="${glow}" fill-opacity=".16"/>${ring}<circle cx="${nd.x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${nd.r.toFixed(1)}" fill="${col}" stroke="rgba(255,248,228,.75)" stroke-width=".9"/><circle cx="${(nd.x - nd.r * 0.28).toFixed(1)}" cy="${(cy - nd.r * 0.28).toFixed(1)}" r="${(nd.r * 0.32).toFixed(1)}" fill="#FFFDF5" fill-opacity=".75"/></g>`;
  });
  const svgWrap = h('div', { class: 'gw-visual' });
  svgWrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="gw-svg" aria-hidden="true">${verts}${curves}${orbs}</svg>`;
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
      h('div', null, h('span', { class: 'eyebrow' }, 'มวลรวมทั้งหมด'), h('div', { class: 'm-big num', 'data-flash': '' }, h('small', null, '฿'), tw('wall-tot', allTotal, 'bal'))),
      h('div', { class: 'gw-split num' },
        h('div', null, 'ใช้ได้ ', h('b', { class: 'bal' }, money(avail))),
        savings > 0 ? h('div', { class: 'gw-sav' }, 'เงินเก็บ ', h('b', { class: 'bal' }, money(savings))) : null)),
    svgWrap, labels, massBar);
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
  const dIn = (key, attrs, def) => h('input', {
    ...attrs, value: key in S.drafts ? S.drafts[key] : def,
    oninput: (e) => { S.drafts[key] = e.target.value; }
  });

  const startInput = dIn('start', { class: 'input', type: 'date', id: 'start-date' }, b.startDate || '');
  const startBtn = h('button', { class: 'btn ghost sm', type: 'button' }, 'บันทึก');
  startBtn.onclick = busy(startBtn, async () => {
    if (!startInput.value) throw new Error('เลือกวันที่ก่อน');
    await api('setStartDate', { date: startInput.value }); toast('บันทึกวันเริ่มใช้แล้ว');
  }, ['start']);

  const cards = ws.map((w, idx) => {
    const lk = walletLook(w);
    const balNum = Number(w.balance || 0);
    const pct = balNum > 0 ? Math.round((balNum / posSum) * 100) : 0;
    const subParts = [];
    if (lk.lbl !== w.name) subParts.push(lk.lbl);
    if (pct > 0) subParts.push(`${pct}%`);

    let diff = null;
    if (w.difference !== null && w.difference !== undefined) {
      diff = Math.abs(w.difference) < 0.005
        ? h('span', { class: 'diff-ok' }, 'ยอดตรง')
        : h('span', { class: 'diff-bad num bal' }, `ต่าง ${w.difference > 0 ? '+' : '−'}${money(Math.abs(w.difference))}`);
    }

    const counted = dIn(w.name + ':counted', { class: 'input num', type: 'number', inputmode: 'decimal', step: '0.01', placeholder: 'ยอดในแอพธนาคารตอนนี้' }, w.counted === null ? '' : w.counted);
    const cntBtn = h('button', { class: 'btn sm', type: 'button' }, 'เทียบ');
    cntBtn.onclick = busy(cntBtn, async () => {
      if (counted.value === '' || !isFinite(Number(counted.value))) throw new Error('ใส่ยอดจริงเป็นตัวเลข');
      const val = Number(counted.value);
      if (Math.abs(val - balNum) < 0.005) S.celebrateWallet = w.name;
      S.recWallet = null;
      await api('setCounted', { name: w.name, counted: val });
    }, [w.name + ':counted']);

    const opening = dIn(w.name + ':opening', { class: 'input num', type: 'number', inputmode: 'decimal', step: '0.01' }, w.opening);
    const openBtn = h('button', { class: 'btn ghost sm', type: 'button' }, 'บันทึก');
    openBtn.onclick = busy(openBtn, async () => {
      if (opening.value === '' || !isFinite(Number(opening.value))) throw new Error('ใส่ยอดตั้งต้นเป็นตัวเลข');
      await api('setWalletOpening', { name: w.name, opening: Number(opening.value) }); toast('บันทึกยอดตั้งต้นแล้ว');
    }, [w.name + ':opening']);

    const newName = dIn(w.name + ':name', { class: 'input', type: 'text', maxlength: '30' }, w.name);
    const renBtn = h('button', { class: 'btn ghost sm', type: 'button' }, 'เปลี่ยนชื่อ');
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

    const recOpen = S.recWallet === w.name;
    const mainRow = h('div', { class: 'wc-main', 'data-flash': '' },
      h('div', { class: 'wc-left' },
        h('span', { class: 'w-ico', style: `--wh:${lk.h}` }, svgIcon(lk.ico, 18)),
        h('div', null,
          h('div', { class: 'wc-name' }, w.name),
          h('div', { class: 'wc-sub num' }, subParts.join(' · ')))),
      h('div', { class: 'wc-right' },
        tw('ww:' + w.name, balNum, 'num bal w-amt' + (balNum < 0 ? ' neg' : '')),
        h('div', { class: 'wc-acts' },
          diff,
          h('button', {
            type: 'button', class: 'rec-btn',
            onclick: () => { buzz(5); S.recWallet = recOpen ? null : w.name; render(); }
          }, recOpen ? 'ปิด' : 'เทียบยอด'))));

    const moreSum = h('summary', null, h('span', null, 'ยอดตั้งต้น & แก้ชื่อกระเป๋า'), h('span', { class: 'chev', 'aria-hidden': 'true' }, uiIcon('chevR', 15)));
    const moreDet = h('details', {
      class: 'wallet-more', open: S.openWallets.has(w.name),
      ontoggle: (e) => { if (e.target.open) S.openWallets.add(w.name); else S.openWallets.delete(w.name); }
    }, moreSum, h('div', { class: 'body stack' },
      h('p', { class: 'hint' }, 'ยอดในระบบ = ยอดตั้งต้น + รายการตั้งแต่วันเริ่มใช้'),
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'ยอดตั้งต้น'), opening), openBtn),
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'ชื่อกระเป๋า'), newName), renBtn)));
    moreSum.addEventListener('click', () => { if (!moreDet.open) cardFlip(mainRow); });

    const card = h('div', { class: 'wallet-card', id: 'wcard-' + idx, style: `--wh:${lk.h}` },
      mainRow,
      recOpen ? h('div', { class: 'rec-inline' }, counted, cntBtn) : null,
      w.difference && Math.abs(w.difference) >= 0.005
        ? h('p', { class: 'hint', style: 'margin-top:6px' }, w.difference < 0 ? 'เงินจริงน้อยกว่าในระบบ อาจมีรายจ่ายที่ลืมจด' : 'เงินจริงมากกว่าในระบบ อาจมีรายรับที่ลืมจด')
        : null,
      moreDet);

    if (S.flipWallet === w.name) { S.flipWallet = null; afterPaint(() => cardFlip(mainRow)); }
    if (S.celebrateWallet === w.name && diff && diff.classList.contains('diff-ok')) {
      S.celebrateWallet = null;
      afterPaint(() => {
        buzz([10, 30, 12]);
        springEl(diff, [{ transform: 'scale(.82)' }, { transform: 'scale(1.14)', offset: 0.45 }, { transform: 'scale(1)' }], 320);
        miniSparkle(diff);
      });
    }
    return card;
  });

  const addName = dIn('add:name', { class: 'input', type: 'text', maxlength: '30', placeholder: 'เช่น SCB' }, '');
  const addType = h('select', { class: 'input' }, ['Bank', 'E-wallet', 'Cash', 'Savings', 'Other'].map((t) => h('option', { value: t }, t)));
  const addBtn = h('button', { class: 'btn', type: 'button' }, 'เพิ่มกระเป๋า');
  addBtn.onclick = busy(addBtn, async () => {
    if (!addName.value.trim()) throw new Error('ใส่ชื่อกระเป๋าก่อน');
    await api('addWallet', { name: addName.value.trim(), type: addType.value, opening: 0 }); toast('เพิ่มกระเป๋าแล้ว');
  }, ['add:name']);

  const startLbl = b.startDate ? dayLabel(b.startDate) : '';
  const startDisp = !b.startDate ? 'ยังไม่ตั้ง' : (startLbl === 'วันนี้' || startLbl === 'เมื่อวาน' ? startLbl : `${startLbl} ${b.startDate.slice(0, 4)}`);
  const startDrawer = h('details', { class: 'grav-drawer', open: ('start' in S.drafts) || !b.startDate },
    h('summary', null, h('span', null, 'วันเริ่มใช้แอพ'), h('span', { class: 'num muted' }, startDisp)),
    h('div', { class: 'gd-body stack' },
      h('p', { class: 'hint' }, 'ยอดคงเหลือนับเฉพาะรายการตั้งแต่วันนี้'),
      h('div', { class: 'row' }, h('div', { class: 'field' }, startInput), startBtn)));

  const addDrawer = h('details', { class: 'grav-drawer', open: 'add:name' in S.drafts },
    h('summary', null, h('span', null, 'เพิ่มกระเป๋าใหม่'), uiIcon('plus', 16)),
    h('div', { class: 'gd-body stack' }, addName, addType, addBtn));

  const warpSw = h('button', {
    type: 'button', class: 'g-sw', role: 'switch',
    'aria-checked': String(!!S.bhWarp), 'aria-label': 'เปิด-ปิดเลนส์บิดพื้นหลังรอบหลุมดำ',
    onclick: () => {
      buzz(6);
      S.bhWarp = !S.bhWarp;
      LS.set('ttm_bh_warp', S.bhWarp);
      if (typeof syncBhWarp === 'function') syncBhWarp();
      warpSw.setAttribute('aria-checked', String(S.bhWarp));
      if (S.viewKey) S.viewKey.wallets = S.lastKey = viewSig('wallets');
      toast(S.bhWarp ? 'เปิดเลนส์บิดพื้นหลังแล้ว · ลองเลื่อนจอดูเลย' : 'ปิดเลนส์บิดพื้นหลังแล้ว (โหมดลื่นปกติ)');
    }
  });

  $('#v-wallets').replaceChildren(
    h('header', { class: 'v-head' }, h('div', null, h('div', { class: 'eyebrow' }, `สนามแรงโน้มถ่วง · ${ws.length} กระเป๋า`), h('h1', { class: 'v-title' }, 'กระเป๋า'))),
    gravWellCard(ws, allTotal, savings),
    h('section', { class: 'grav-list' }, cards),
    h('section', { class: 'grav-tools' }, startDrawer, addDrawer,
      h('div', { class: 'grav-toggle' },
        h('div', null, h('div', { class: 'gt-head' }, 'บิดพื้นหลังรอบหลุมดำ', h('span', { class: 'gt-tag' }, 'ทดลอง')),
          h('div', { class: 'gt-sub' }, 'ดึงภาพและตัวเลขข้างหลังให้โค้งตามแรงโน้มถ่วงจริง')),
        warpSw)),
    h('section', { class: 'grav-foot' },
      S.installEvt ? h('button', { class: 'btn', type: 'button', onclick: async () => { S.installEvt.prompt(); S.installEvt = null; render(); } }, 'ติดตั้งเป็นแอพบนหน้าจอ') : null,
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { S.view = 'setup'; render(); } }, 'ตั้งค่าการเชื่อมต่อ'),
      h('p', { class: 'hint' }, `TT Money ${APP_VERSION}`)));
}
