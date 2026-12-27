// TT Money: เรียนรู้จากประวัติที่จด (โหลดหลัง days.js ก่อน app.js ใช้ global scope ร่วมกัน: ชื่อระดับบนสุดขึ้นต้น INS_/ins ห้ามซ้ำ)
// ฟังก์ชันล้วน: ไม่แตะ DOM ไม่ใช้เน็ต ทดสอบด้วย node ได้ (node tools/insight-test.js)
//   1) insRecurring: หารายการประจำเดือนเอง (บิล ค่าเน็ต Spotify ค่าห้อง เงินเดือน โอนเข้าเงินเก็บ)
//   2) insForecast:  คาดว่าสิ้นเดือน "เงินที่ใช้ได้" (กระเป๋าที่ไม่ใช่เงินเก็บ) จะเหลือเท่าไหร่
//   3) insTune:      ยิ่งจดเยอะยิ่งแม่น = ทดสอบย้อนหลังกับประวัติจริง (backtest) แล้วเลือกค่าตั้งที่ทายแม่นที่สุดเอง
// วันที่ทั้งหมดเป็นสตริง 'YYYY-MM-DD' ตามเวลาในเครื่อง แปลงเป็นเลขวัน (นับจาก 1970-01-01) ด้วย Date.UTC จะได้ไม่เพี้ยนเพราะโซนเวลา
'use strict';

const INS_DAY_MS = 86400000;
const insDayNum = (ymd) => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / INS_DAY_MS);
const insNumYmd = (n) => new Date(n * INS_DAY_MS).toISOString().slice(0, 10);
const insDow = (n) => (((n + 4) % 7) + 7) % 7;   // 1970-01-01 เป็นวันพฤหัส (0 = อาทิตย์)
const insMonthIdx = (ymd) => +ymd.slice(0, 4) * 12 + (+ymd.slice(5, 7) - 1);
const insDim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m = 1..12
function insMedian(a) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

// โน้ตเดียวกันแต่ต่างเดือน ("ค่าเน็ต ธ.ค." กับ "ค่าเน็ต พ.ย. 2569") ต้องถือเป็นรายการเดียวกัน: ตัดชื่อเดือน ตัวเลข เว้นวรรค เครื่องหมาย
const INS_MONTH_WORDS = new RegExp([
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  'ม\\.ค\\.?', 'ก\\.พ\\.?', 'มี\\.ค\\.?', 'เม\\.ย\\.?', 'พ\\.ค\\.?', 'มิ\\.ย\\.?', 'ก\\.ค\\.?', 'ส\\.ค\\.?', 'ก\\.ย\\.?', 'ต\\.ค\\.?', 'พ\\.ย\\.?', 'ธ\\.ค\\.?',
  '\\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b', 'เดือน', 'งวด', 'รอบ'
].join('|'), 'gi');
function insNoteKey(s) {
  return String(s || '').toLowerCase().replace(INS_MONTH_WORDS, '')
    .replace(/[0-9๐-๙]/g, '').replace(/[\s.,:;!?'"()[\]{}\-_/\\#*+=~|<>@%&^$]/g, '');
}

// ชื่อที่โชว์: "AIS พ.ย." ของเดือนที่แล้ว ไม่ควรขึ้นเป็นบิลเดือนนี้ ตัดชื่อเดือน/ปีออก
function insCleanName(s) {
  return String(s || '').replace(INS_MONTH_WORDS, ' ').replace(/\b(?:25|20)\d{2}\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// รายการ → แถวสำหรับวิเคราะห์  delta = ผลต่อ "เงินที่ใช้ได้" (ลบ = เงินออก บวก = เงินเข้า, ของในกระเป๋าเงินเก็บไม่นับ)
// โอนจากกระเป๋าใช้จ่ายเข้าเงินเก็บ = เงินออก (ออมทุกเดือนก็นับเป็นรายการประจำได้), โอนกลับ = เงินเข้า
function insRows(items, savingNames) {
  const sav = new Set(savingNames || []);
  const out = [];
  for (const t of items || []) {
    if (!t || t.deleted === true || t.deleted === 'Y') continue;
    const dt = String(t.dateTime || '').replace('T', ' ');
    if (!/^\d{4}-\d{2}-\d{2}/.test(dt)) continue;
    const yr = +dt.slice(0, 4), mo = +dt.slice(5, 7), dd = +dt.slice(8, 10);
    if (mo < 1 || mo > 12 || dd < 1 || dd > insDim(yr, mo)) continue;
    const amt = Number(t.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    let delta = 0;
    if (t.type === 'Expense') delta = sav.has(t.wallet) ? 0 : -amt;
    else if (t.type === 'Income') delta = sav.has(t.wallet) ? 0 : amt;
    else if (t.type === 'Transfer') {
      const a = sav.has(t.wallet), b = sav.has(t.toWallet);
      delta = a === b ? 0 : a ? amt : -amt;
    }
    if (!delta) continue;
    const ymd = dt.slice(0, 10);
    const to = t.type === 'Transfer' ? (t.toWallet || '') : '';
    out.push({
      id: t.id, ymd, day: insDayNum(ymd), type: t.type, cat: t.category || '', note: t.note || '', wallet: t.wallet || '', to, delta,
      key: `${delta < 0 ? '-' : '+'}|${t.type}|${t.category || ''}|${to}|${insNoteKey(t.note)}`
    });
  }
  return out.sort((a, b) => a.day - b.day);
}

// ---------------------------------------------------------------- 1) รายการประจำเดือน
// จัดกลุ่มตาม (ประเภท + หมวด + โน้ตที่ตัดชื่อเดือน/ตัวเลขแล้ว) แล้วดูว่ากลุ่มไหนมาเดือนละครั้ง วันที่ใกล้ ๆ เดิม ยอดใกล้ ๆ เดิม
// ความมั่นใจ (conf 0-1) = เจอมากี่เดือน × มาครบทุกเดือนไหม × วันที่สม่ำเสมอแค่ไหน × ยอดนิ่งแค่ไหน
//   เจอ 2 เดือน ≈ 0.65, 3 เดือน ≈ 0.83, 6 เดือน ≈ 0.98 (ถ้าตรงเป๊ะทุกครั้ง)  = ยิ่งมีประวัติยาว ยิ่งมั่นใจ
// เรียนจากเดือนที่จบแล้วเท่านั้น เดือนนี้ใช้ดูว่าจ่ายแล้วหรือยัง
const INS_SHOW = 0.5;    // ความมั่นใจขั้นต่ำที่จะโชว์
const INS_TRUST = 0.6;   // ความมั่นใจขั้นต่ำที่จะเอาไปหักจากงบ/คาดการณ์
function insRecurring(rows, today) {
  const tN = insDayNum(today), tY = +today.slice(0, 4), tM = +today.slice(5, 7), tMi = insMonthIdx(today);
  const groups = new Map();
  for (const r of rows) {
    if (r.day > tN) continue;
    if (!groups.has(r.key)) groups.set(r.key, []);
    groups.get(r.key).push(r);
  }
  const out = [];
  for (const [key, g] of groups) {
    const byM = new Map();
    for (const r of g) {
      const mi = insMonthIdx(r.ymd);
      if (!byM.has(mi)) byM.set(mi, []);
      byM.get(mi).push(r);
    }
    const mis = [...byM.keys()].sort((a, b) => a - b);
    const past = mis.filter((mi) => mi < tMi);
    if (past.length < 2) continue;
    if (g.length / mis.length > 1.5) continue;   // มาบ่อยกว่าเดือนละครั้ง = นิสัยใช้จ่าย (กาแฟ ข้าว) ไม่ใช่บิล

    // วันที่ในเดือน: 30 กับ 1 ห่างกันแค่ 1-2 วัน (จ่ายสิ้นเดือน/ต้นเดือนสลับกัน) จึงหาค่าอ้างอิงแบบวงกลมรอบ 31 วันแล้วคลี่ ±15.5 วัน
    const firsts = past.map((mi) => byM.get(mi)[0]);
    let sx = 0, sy = 0;
    for (const r of firsts) { const a = ((+r.ymd.slice(8, 10) - 1) / 31) * 2 * Math.PI; sx += Math.cos(a); sy += Math.sin(a); }
    const ref = Math.hypot(sx, sy) > 1e-6 ? 1 + (((Math.atan2(sy, sx) / (2 * Math.PI)) % 1 + 1) % 1) * 31 : +firsts[firsts.length - 1].ymd.slice(8, 10);
    const doms = firsts.map((r) => {
      let d = +r.ymd.slice(8, 10);
      if (d - ref > 15.5) d -= 31; else if (ref - d > 15.5) d += 31;
      return d;
    });
    const dom = insMedian(doms);
    const domMad = insMedian(doms.map((d) => Math.abs(d - dom)));
    // ยอด: ค่ากลาง (median) ของ 4 เดือนล่าสุด ไม่ใช่ค่าเฉลี่ย เดือนที่แปลก ๆ เดือนเดียวจะไม่ดึงทั้งหมด
    const amts = past.slice(-4).map((mi) => Math.abs(byM.get(mi).reduce((s, r) => s + r.delta, 0)));
    const amount = insMedian(amts);
    if (amount < 1) continue;
    const amtMad = insMedian(amts.map((a) => Math.abs(a - amount)));

    const cover = past.length / (tMi - past[0]);   // ตั้งแต่เจอครั้งแรกถึงเดือนที่แล้ว มาครบกี่ส่วน (เลิกจ่ายไปแล้ว = ค่อย ๆ ตก)
    const evidence = 1 - Math.exp(-(past.length - 1) / 1.5);
    const dayReg = Math.exp(-domMad / 4);
    const amtReg = Math.exp(-(amtMad / amount) / 0.5);
    const conf = cover * Math.pow(evidence, 0.6) * Math.pow(dayReg, 0.5) * Math.pow(amtReg, 0.3);
    if (conf < INS_SHOW) continue;

    const dim = insDim(tY, tM);
    let rd = Math.round(dom);
    if (rd <= 0) rd += 31; else if (rd > 31) rd -= 31;
    const dueD = Math.max(1, Math.min(dim, rd));
    const dueYmd = `${tY}-${String(tM).padStart(2, '0')}-${String(dueD).padStart(2, '0')}`;
    const cur = byM.get(tMi) || null;
    const last = g[g.length - 1];
    out.push({
      key, conf, months: past.length, sign: last.delta < 0 ? -1 : 1, type: last.type, cat: last.cat, to: last.to, wallet: last.wallet,
      name: insCleanName(last.note) || (last.type === 'Transfer' ? `โอนเข้า ${last.to}` : last.cat), note: insCleanName(last.note),
      amount: Math.round(amount * 100) / 100, dom: dueD,
      paid: cur ? { amount: Math.abs(cur.reduce((s, r) => s + r.delta, 0)), ymd: cur[0].ymd } : null,
      dueYmd, daysUntil: insDayNum(dueYmd) - tN
    });
  }
  return out.sort((a, b) => (!!a.paid - !!b.paid) || a.daysUntil - b.daysUntil || b.amount - a.amount);
}

// ---------------------------------------------------------------- 2) ใช้จ่ายทั่วไปรายวัน
// x[i] = เงินออกของวัน start+i ที่ไม่ใช่รายการประจำ (วันที่ไม่ได้จ่ายเลยก็นับเป็น 0 สำคัญมาก ไม่งั้นค่าเฉลี่ยจะสูงเกินจริง)
function insDaily(rows, skipKeys, start, end) {
  const x = new Float64Array(Math.max(0, end - start + 1));
  for (const r of rows) {
    if (r.delta >= 0 || skipKeys.has(r.key) || r.day < start || r.day > end) continue;
    x[r.day - start] -= r.delta;
  }
  return x;
}

// โมเดล: ค่าเฉลี่ยถ่วงน้ำหนัก (วันใหม่สำคัญกว่าวันเก่า ครึ่งหนึ่งทุก H วัน) แยกตามวันในสัปดาห์
// วันในสัปดาห์ที่มีข้อมูลน้อย ถูกดึงเข้าหาค่าเฉลี่ยรวม (เหมือนมีวันสมมุติ A วันที่ใช้เท่าค่าเฉลี่ย = shrinkage แบบ Bayes)
//   ข้อมูลน้อย → ทุกวันเท่ากันหมด, ข้อมูลเยอะ → เห็นเองว่าเสาร์อาทิตย์ใช้เยอะกว่า
// วันที่ซื้อของก้อนใหญ่นาน ๆ ครั้ง (หูฟัง ของขวัญ) ถูกตัดยอดไว้ที่เปอร์เซ็นไทล์ 95 ไม่ให้ดึงค่าเฉลี่ยทั้งเดือน
function insCap(x, n) {
  if (n <= 0) return Infinity;
  const pos = [];
  for (let i = 0; i < n; i++) if (x[i] > 0) pos.push(x[i]);
  if (pos.length < 10) return Infinity;
  pos.sort((a, b) => a - b);
  return pos[Math.floor((pos.length - 1) * 0.95)];
}
function insFit(x, n, start, H, A, cap) {
  if (n <= 0) return null;
  if (cap === undefined) cap = insCap(x, n);
  const kw = [0, 0, 0, 0, 0, 0, 0], kx = [0, 0, 0, 0, 0, 0, 0];
  let sw = 0, sx = 0;
  const decay = Number.isFinite(H) ? Math.pow(0.5, 1 / H) : 1;
  let w = 1;   // วันล่าสุด (n-1) น้ำหนัก 1 ย้อนไปทีละวันคูณ decay
  for (let i = n - 1; i >= 0; i--, w *= decay) {
    const v = Math.min(x[i], cap), k = insDow(start + i);
    sw += w; sx += w * v; kw[k] += w; kx[k] += w * v;
  }
  const base = sx / sw;
  const f = kw.map((kwk, k) => (Number.isFinite(A) ? (kx[k] + A * base) / (kwk + A) : base));
  return { base, f, cap };
}
const insPredict = (fit, fromDay, toDay) => {
  let s = 0;
  for (let d = fromDay; d <= toDay; d++) s += fit.f[insDow(d)];
  return s;
};

// ---------------------------------------------------------------- 3) เรียนรู้ค่าตั้งจากประวัติจริง (backtest)
// ทำเป็นว่า "ย้อนไปยืนอยู่วันที่ 1, 8, 15, 22 ของเดือนที่ผ่านมา" ใช้แค่ข้อมูลก่อนวันนั้นทาย ว่าที่เหลือของเดือนจะใช้เท่าไหร่
// แล้วเทียบกับที่ใช้จริง ลองทุกค่าตั้งในตาราง เลือกค่าที่คลาดรวมน้อยที่สุด
// ยิ่งจดมานาน ยิ่งมีข้อสอบย้อนหลังเยอะ ค่าตั้งที่เลือกได้ยิ่งเข้ากับนิสัยการใช้เงินของเจ้าของจริง ๆ
const INS_GRID_H = [14, 30, 60, 120, Infinity];      // ครึ่งชีวิตของน้ำหนัก (วัน): จำสั้น ↔ จำยาว
const INS_GRID_A = [2, 7, 21, Infinity];             // ความเชื่อว่าทุกวันเท่ากัน: น้อย = เชื่อข้อมูลวันในสัปดาห์มาก
const INS_DEFAULT = { H: 60, A: 7 };
const INS_MIN_TESTS = 4;
function insTune(x, start, endDay) {
  const tests = [];
  const first = insNumYmd(start), last = insNumYmd(endDay);
  for (let mi = insMonthIdx(first); mi < insMonthIdx(last); mi++) {
    const y = Math.floor(mi / 12), m = mi % 12 + 1;
    const mEnd = insDayNum(`${y}-${String(m).padStart(2, '0')}-${String(insDim(y, m)).padStart(2, '0')}`);
    if (mEnd >= endDay) break;
    for (const dd of [1, 8, 15, 22]) {
      const c = insDayNum(`${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
      if (c - start < 21) continue;   // มีข้อมูลก่อนหน้าน้อยกว่า 3 สัปดาห์ ทายไปก็ไม่ยุติธรรม
      let actual = 0;
      for (let d = c; d <= mEnd; d++) actual += x[d - start];
      tests.push({ c, mEnd, actual, cap: insCap(x, c - start) });
    }
  }
  const score = (H, A) => {
    let err = 0, tot = 0;
    for (const t of tests) {
      const fit = insFit(x, t.c - start, start, H, A, t.cap);
      err += Math.abs(insPredict(fit, t.c, t.mEnd) - t.actual);
      tot += t.actual;
    }
    return tot > 0 ? err / tot : null;   // WAPE: คลาดรวม ÷ ใช้จริงรวม
  };
  const naive = tests.length ? score(Infinity, Infinity) : null;   // ค่าเฉลี่ยธรรมดาทุกวันเท่ากัน (ไว้เทียบ)
  if (tests.length < INS_MIN_TESTS) return { ...INS_DEFAULT, tests: tests.length, err: null, naive };
  let best = null;
  for (const H of INS_GRID_H) for (const A of INS_GRID_A) {
    const e = score(H, A);
    if (e !== null && (!best || e < best.err - 1e-9)) best = { H, A, err: e };
  }
  if (!best) return { ...INS_DEFAULT, tests: tests.length, err: null, naive };
  return { ...best, tests: tests.length, naive };
}

// ---------------------------------------------------------------- รวม: คาดการณ์สิ้นเดือน
// สิ้นเดือนเหลือ ≈ เงินใช้ได้ตอนนี้ − บิลที่ยังไม่จ่าย + รายรับประจำที่ยังไม่เข้า − ใช้จ่ายทั่วไปที่น่าจะเกิดอีก
// (รายรับที่ไม่ประจำไม่เดา: คาดแบบระวังตัวไว้ก่อน)
const INS_MIN_DAYS = 7;
// notBill = key ของรายการที่เจ้าของบอกว่า "ไม่ใช่บิล" ไม่นับเป็นรายการประจำ (กลับไปนับเป็นใช้จ่ายทั่วไป)
function insForecast(rows, today, avail, notBill) {
  const tN = insDayNum(today);
  const nb = new Set(notBill || []);
  const all = insRecurring(rows, today);
  const rec = all.filter((r) => !nb.has(r.key));
  const hidden = all.filter((r) => nb.has(r.key)).map((r) => ({ key: r.key, name: r.name }));
  const trusted = rec.filter((r) => r.conf >= INS_TRUST && !r.paid);
  const bills = trusted.filter((r) => r.sign < 0 && r.daysUntil >= -10);    // เลยกำหนดมานานแล้ว = เดือนนี้อาจไม่จ่าย
  const incomes = trusted.filter((r) => r.sign > 0 && r.daysUntil >= -3);
  const sum = (a) => Math.round(a.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const trustedKeys = new Set(rec.filter((r) => r.conf >= INS_TRUST).map((r) => r.key));
  const billPaidToday = rows.filter((r) => r.day === tN && r.type === 'Expense' && trustedKeys.has(r.key)).reduce((s, r) => s - r.delta, 0);
  const base = { rec, hidden, bills, incomes, billsSum: sum(bills), incomeSum: sum(incomes), billPaidToday };

  const past = rows.filter((r) => r.day <= tN);
  if (!past.length || tN - past[past.length - 1].day > 21) return { ...base, learning: true, days: 0 };
  // เริ่มนับจากช่วงที่จดต่อเนื่องล่าสุด: เคยหายไปไม่จดเกิน 3 สัปดาห์ ข้อมูลก่อนหน้านั้นไม่เอามาเฉลี่ย (วันว่าง ๆ จะดึงค่าเฉลี่ยต่ำเกินจริง)
  let start = past[0].day;
  for (let i = 1; i < past.length; i++) if (past[i].day - past[i - 1].day > 21) start = past[i].day;
  const days = tN - start;   // วันที่จบแล้ว (ไม่นับวันนี้)
  if (days < INS_MIN_DAYS) return { ...base, learning: true, days };

  const x = insDaily(past, trustedKeys, start, tN);
  const tune = insTune(x, start, tN);
  const fit = insFit(x, days, start, tune.H, tune.A);
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  const endN = insDayNum(`${today.slice(0, 8)}${String(insDim(y, m)).padStart(2, '0')}`);
  const spentToday = x[days];
  const restToday = Math.max(0, fit.f[insDow(tN)] - spentToday);
  const disc = restToday + insPredict(fit, tN + 1, endN);
  const end = avail - base.billsSum + base.incomeSum - disc;
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    ...base, learning: false, days, tune, fit, daysLeft: endN - tN + 1,
    disc: Math.round(disc), perDay: Math.round(disc / (endN - tN + 1)), avail: r2(avail), end: Math.round(end),
    weekday: fit.f.map((v) => (fit.base > 0 ? v / fit.base : 1))   // วันไหนใช้มาก/น้อยกว่าปกติกี่เท่า
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { insCleanName, insDayNum, insNumYmd, insDow, insDim, insNoteKey, insRows, insRecurring, insDaily, insCap, insFit, insTune, insForecast, INS_TRUST };
}
