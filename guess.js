// TT Money: ผู้ช่วยตอนจด เรียนจากรายการที่จดเอง (โหลดหลัง insight.js ก่อน app.js ใช้ global scope ร่วมกัน: ชื่อระดับบนสุดขึ้นต้น GS_/gs ห้ามซ้ำ)
// ฟังก์ชันล้วน: ไม่แตะ DOM ไม่ใช้เน็ต ทดสอบด้วย node ได้ (node tools/guess-test.js)  ใช้ insDayNum/insNoteKey จาก insight.js
//   1) gsBuild + gsPredict: เดาว่าตอนนี้จะจดอะไร (Naive Bayes จากช่วงเวลา + วันในสัปดาห์ + ความถี่ที่ถ่วงน้ำหนักให้ของใหม่สำคัญกว่า)
//      ทุกรายการที่บันทึก = ตัวอย่างใหม่ให้เรียน และวัดความแม่นเองโดยทายย้อนหลังทีละรายการ (ใช้แค่ข้อมูลก่อนหน้ารายการนั้น)
//   2) gsCatFromNote: พิมพ์โน้ตแล้วเดาหมวด (Naive Bayes บนตัวอักษรทีละ 2-3 ตัว ไทยไม่ต้องตัดคำ พิมพ์ผิดนิดหน่อยก็ยังเดาถูก)
//   3) gsAmountCheck: ยอดผิดปกติมากเมื่อเทียบกับหมวดเดิม (น่าจะพิมพ์ศูนย์เกิน/ขาด)
//   4) gsFuzzy*: ค้นหาแบบพิมพ์ผิดก็เจอ (edit distance แบบหาในข้อความ + ตัดวรรณยุกต์ก่อนเทียบ)
'use strict';

// ---------------------------------------------------------------- ข้อความ
// ตัดวรรณยุกต์/ไม้ไต่คู้/การันต์ + เว้นวรรค/เครื่องหมาย: "แม็คโคร" = "แมคโคร", "Grab Food" = "grabfood"
const GS_MARKS = /[็-๎]/g;
const GS_PUNCT = /[\s.,:;!?'"()[\]{}\-_/\\#*+=~|<>@%&^$]/g;
const gsNorm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/\u0E4D([่-๋]?)\u0E32/g, '$1\u0E33').replace(GS_MARKS, '').replace(GS_PUNCT, '');

// ระยะแก้คำที่น้อยที่สุดระหว่าง q กับ "ส่วนใดส่วนหนึ่ง" ของ t (Sellers + สลับตัวอักษรติดกัน นับ 1)
// เกิน maxD = คืน Infinity (หยุดคำนวณกลางทาง)
function gsFuzzyDist(q, t, maxD) {
  const m = q.length, n = t.length;
  if (!m) return 0;
  if (m - maxD > n) return Infinity;
  let pp = new Array(n + 1).fill(0), p = new Array(n + 1).fill(0), c = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    c[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = q[i - 1] === t[j - 1] ? 0 : 1;
      let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + cost);
      if (i > 1 && j > 1 && q[i - 1] === t[j - 2] && q[i - 2] === t[j - 1]) v = Math.min(v, pp[j - 2] + 1);
      c[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxD) return Infinity;
    const tmp = pp; pp = p; p = c; c = tmp;
  }
  let best = Infinity;
  for (let j = 0; j <= n; j++) if (p[j] < best) best = p[j];
  return best <= maxD ? best : Infinity;
}
// คำสั้นห้ามคลาด (จะเจอมั่วไปหมด) ตัวเลขต้องตรงเป๊ะ
const gsMaxD = (w) => (/^\d+$/.test(w) ? 0 : w.length <= 2 ? 0 : w.length <= 5 ? 1 : 2);
// คำค้น (หลายคำ) กับข้อความ: 0 = ตรงทุกคำ, 1 = ตรงแบบใกล้เคียง, -1 = ไม่ตรง
function gsMatch(words, hayNorm) {
  let fuzzy = false;
  for (const w of words) {
    if (!w) continue;
    if (hayNorm.includes(w)) continue;
    const d = gsMaxD(w);
    if (!d || gsFuzzyDist(w, hayNorm, d) === Infinity) return -1;
    fuzzy = true;
  }
  return fuzzy ? 1 : 0;
}
const gsWords = (q) => String(q || '').toLowerCase().split(/\s+/).map(gsNorm).filter(Boolean);

// ---------------------------------------------------------------- ตัวช่วยตัวเลข/เวลา
function gsMedian(a) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}
// เวลาเป็นวงกลม (23:50 กับ 00:10 ห่างกัน 20 นาที): เฉลี่ยแบบมุม แล้ววัดว่ากระจายแค่ไหน
function gsTypicalMinute(mins) {
  if (mins.length < 2) return null;
  let sx = 0, sy = 0;
  for (const m of mins) { const a = (m / 1440) * 2 * Math.PI; sx += Math.cos(a); sy += Math.sin(a); }
  const R = Math.hypot(sx, sy) / mins.length;
  if (R < 1e-6) return null;
  let mean = Math.atan2(sy, sx) / (2 * Math.PI) * 1440;
  if (mean < 0) mean += 1440;
  const spread = R >= 1 - 1e-12 ? 0 : Math.sqrt(Math.max(0, -2 * Math.log(Math.min(1, R)))) / (2 * Math.PI) * 1440;   // ส่วนเบี่ยงเบนมาตรฐานแบบวงกลม (นาที)
  return { minute: Math.round(mean / 5) * 5 % 1440, spread };
}
const gsHM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const gsLabelKey = (t) => `${t.type}|${(t.category || '').trim()}|${insNoteKey(t.note)}`;

// ---------------------------------------------------------------- 1) โมเดลเดาตอนจด
// แต่ละ "ป้าย" (ประเภท + หมวด + โน้ตที่ตัดชื่อเดือน/ตัวเลขแล้ว) เก็บน้ำหนักรวม + น้ำหนักแยกตามช่วง 2 ชม. + วันในสัปดาห์
// น้ำหนักรายการ = e^(วัน/τ): ของใหม่หนักกว่า (เปลี่ยนนิสัยแล้วโมเดลตามทัน) คิดแบบนี้เพิ่มทีละรายการได้ ไม่ต้องคำนวณย้อนใหม่
const GS_TAU = 120;        // วัน: เก่ากว่า ~4 เดือนน้ำหนักเหลือ ~1/3
const GS_EVAL = 60;        // วัดความแม่นจากกี่รายการล่าสุด
const GS_MIN_TRAIN = 15;   // ต้องเคยจดอย่างน้อยกี่รายการถึงเริ่มเดา
function gsExample(t) {
  if (!t || (t.type !== 'Expense' && t.type !== 'Income') || !t.category || t.deleted === true || t.deleted === 'Y') return null;
  const dt = String(t.dateTime || '').replace('T', ' ');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(dt)) return null;
  if (/^เติมเงินเพื่อจ่าย/.test(t.note || '')) return null;
  const amount = Number(t.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const yr = +dt.slice(0, 4), mo = +dt.slice(5, 7), dd = +dt.slice(8, 10);
  if (mo < 1 || mo > 12 || dd < 1 || dd > insDim(yr, mo)) return null;
  const hh = +dt.slice(11, 13), mm = +dt.slice(14, 16);
  if (hh > 23 || mm > 59) return null;
  const day = insDayNum(dt.slice(0, 10)), minute = hh * 60 + mm;
  return { t, day, minute, dow: (((day + 4) % 7) + 7) % 7, hb: Math.min(11, Math.floor(minute / 120)), key: gsLabelKey(t), legacy: t.source === 'legacy', at: dt };
}
function gsBuild(items) {
  const ex = [];
  for (const t of items || []) { const e = gsExample(t); if (e) ex.push(e); }
  ex.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const M = { dayRef: ex.length ? ex[ex.length - 1].day : 0, labels: new Map(), cats: new Map(), catFreq: new Map(), byDay: new Map(), total: { Expense: 0, Income: 0 }, n: 0, hits1: 0, hits3: 0, tried: 0, text: gsTextModel(ex) };
  const evalFrom = ex.length - GS_EVAL;
  ex.forEach((e, i) => {
    if (!e.legacy) {
      if (i >= evalFrom && M.n >= GS_MIN_TRAIN) {   // ทายก่อนเรียน = ข้อสอบที่โมเดลไม่เคยเห็น
        const top = gsPredict(M, e.t.type, e, 3);
        if (top.length) {
          M.tried++;
          if (top[0].key === e.key) M.hits1++;
          if (top.some((g) => g.key === e.key)) M.hits3++;
        }
      }
      gsLearn(M, e);
    }
    gsLearnStats(M, e);
  });
  return M;
}
function gsLearn(M, e) {
  const w = Math.exp(Math.max(-500, Math.min(500, (e.day - M.dayRef) / GS_TAU)));
  let L = M.labels.get(e.key);
  if (!L) {
    L = { key: e.key, type: e.t.type, cat: e.t.category.trim(), note: '', w: 0, hb: new Float64Array(12), dw: new Float64Array(7), n: 0, days: 0, lastDay: null, amounts: [], wallets: [], mins: [] };
    M.labels.set(e.key, L);
  }
  L.w += w; L.hb[e.hb] += w; L.dw[e.dow] += w; L.n++;
  if (L.lastDay !== e.day) { L.days++; L.lastDay = e.day; }
  L.note = (e.t.note || '').trim();   // โน้ตล่าสุดของป้ายนี้ (ไว้กรอกให้)
  L.amounts.push(Number(e.t.amount)); if (L.amounts.length > 6) L.amounts.shift();
  if (e.t.wallet) { L.wallets.push(e.t.wallet); if (L.wallets.length > 6) L.wallets.shift(); }
  M.total[e.t.type] += w;
  M.n++;
  let D = M.byDay.get(e.day);
  if (!D) { D = new Map(); M.byDay.set(e.day, D); }
  D.set(e.key, (D.get(e.key) || 0) + 1);
  // ความถี่ทั้งหมวด: ข้าวเที่ยงจดไปแล้ว (เมนูไหนก็ได้) ไม่ต้องเดาข้าวอีกจาน ถ้าปกติจดหมวดนี้วันละครั้ง
  const ck = 'c:' + e.t.type + '|' + e.t.category.trim();
  let F = M.catFreq.get(ck);
  if (!F) { F = { n: 0, days: 0, lastDay: null }; M.catFreq.set(ck, F); }
  F.n++; if (F.lastDay !== e.day) { F.days++; F.lastDay = e.day; }
  D.set(ck, (D.get(ck) || 0) + 1);
}
// สถิติรายหมวด/รายป้าย: เวลาที่มักจ่าย + ยอดปกติ (ใช้ทั้งจับยอดผิดและตั้งเวลาตอนจดย้อนหลัง)
function gsLearnStats(M, e) {
  const ck = `${e.t.type}|${e.t.category.trim()}`;
  let C = M.cats.get(ck);
  if (!C) { C = { logs: [], mins: [] }; M.cats.set(ck, C); }
  C.logs.push(Math.log(Number(e.t.amount))); if (C.logs.length > 60) C.logs.shift();
  if (!e.legacy && e.minute) {   // 00:00 = ส่วนใหญ่ไม่ได้ใส่เวลาจริง
    C.mins.push(e.minute); if (C.mins.length > 30) C.mins.shift();
    const L = M.labels.get(e.key);
    if (L) { L.mins.push(e.minute); if (L.mins.length > 20) L.mins.shift(); }
  }
}
// ctx = { day, minute, dow, cat? } (ตัวเลขวันแบบ insDayNum) cat = เลือกหมวดเองแล้ว: เดาเฉพาะในหมวด ไม่ตัดที่จดวันนี้แล้ว
function gsPredict(M, type, ctx, k) {
  if (!M || M.n < GS_MIN_TRAIN) return [];
  const wNow = Math.exp(Math.max(-500, Math.min(500, (ctx.day - M.dayRef) / GS_TAU)));
  const hb = ((Math.floor(ctx.minute / 120) % 12) + 12) % 12;
  const rawDow = Number(ctx.dow);
  const dow = Number.isFinite(rawDow) ? ((Math.floor(rawDow) % 7) + 7) % 7 : 0;
  const today = M.byDay.get(ctx.day);
  const out = [];
  let max = -Infinity;
  for (const L of M.labels.values()) {
    if (L.type !== type || (ctx.cat && L.cat !== ctx.cat)) continue;
    // ช่วงเวลาข้างเคียงนับครึ่งหนึ่ง (จ่าย 11:50 กับ 12:10 ก็เรื่องเดียวกัน) + ค่าตั้งต้นเล็ก ๆ กันศูนย์ (Laplace)
    const near = L.hb[hb] + 0.5 * (L.hb[(hb + 11) % 12] + L.hb[(hb + 1) % 12]);
    const pH = (near + 0.3 * wNow) / (L.w * 2 + 3.6 * wNow);
    const pD = (L.dw[dow] + 1 * wNow) / (L.w + 7 * wNow);
    // วันนี้จดป้ายนี้ครบตามปกติแล้ว (ปกติวันละครั้ง แล้ววันนี้จดแล้ว) ไม่เดาซ้ำ: กาแฟเช้าไม่เดาสองรอบ
    const done = today && !ctx.cat ? today.get(L.key) || 0 : 0;
    if (done && done >= Math.max(1, Math.round(L.n / L.days))) continue;
    const ck = 'c:' + L.type + '|' + L.cat, cdone = today && !ctx.cat ? today.get(ck) || 0 : 0;
    if (cdone) { const F = M.catFreq.get(ck); if (cdone >= Math.max(1, Math.round(F.n / F.days))) continue; }
    const s = Math.log(L.w) + Math.log(pH) + 0.6 * Math.log(pD);
    out.push({ L, s });
    if (s > max) max = s;
  }
  let z = 0;
  for (const o of out) { o.p = Math.exp(o.s - max); z += o.p; }
  out.sort((a, b) => b.s - a.s);
  return out.slice(0, k || 3).map(({ L, p }) => ({
    key: L.key, type: L.type, category: L.cat, note: L.note, prob: p / z, n: L.n,
    amount: gsMedian(L.amounts.slice(-5)),
    wallet: gsMode(L.wallets.slice(-5)),
    time: gsTimeOf(L.mins)
  }));
}
function gsMode(a) {
  const c = new Map();
  let best = '', bn = 0;
  for (const x of a) { const v = (c.get(x) || 0) + 1; c.set(x, v); if (v >= bn) { bn = v; best = x; } }
  return best;
}
const gsTimeOf = (mins) => {
  const t = gsTypicalMinute(mins || []);
  return t && t.spread <= 75 ? gsHM(t.minute) : null;   // กระจายเกินชั่วโมงกว่า ๆ = ไม่มีเวลาประจำ
};
// เวลาที่มักจ่ายของรายการนี้: ดูป้าย (หมวด + โน้ต) ก่อน แล้วค่อยดูทั้งหมวด
function gsUsualTime(M, type, category, note) {
  if (!M || !category) return null;
  const L = M.labels.get(`${type}|${category.trim()}|${insNoteKey(note)}`);
  const t = L && L.mins.length >= 2 ? gsTimeOf(L.mins) : null;
  if (t) return t;
  const C = M.cats.get(`${type}|${category.trim()}`);
  return C && C.mins.length >= 3 ? gsTimeOf(C.mins) : null;
}
// ยอดล่าสุดของโน้ตนี้ (โน้ตเดิมเป๊ะ) ไว้เติมยอดจาง ๆ ให้
function gsLabelInfo(M, type, category, note) {
  if (!M || !category) return null;
  const L = M.labels.get(`${type}|${category.trim()}|${insNoteKey(note)}`);
  return L ? { amount: gsMedian(L.amounts.slice(-5)), wallet: gsMode(L.wallets.slice(-5)), n: L.n } : null;
}

// ---------------------------------------------------------------- 2) โน้ต → หมวด
const gsGrams = (s) => {
  const x = '^' + gsNorm(s) + '$', out = [];
  for (let n = 2; n <= 3; n++) for (let i = 0; i + n <= x.length; i++) out.push(x.slice(i, i + n));
  return out;
};
function gsTextModel(ex) {
  const T = { Expense: new Map(), Income: new Map(), vocab: new Set(), exact: new Map() };
  for (const e of ex) {
    const note = (e.t.note || '').trim();
    if (!note) continue;
    const C = T[e.t.type];
    const cat = e.t.category.trim();
    let c = C.get(cat);
    if (!c) { c = { docs: 0, toks: 0, grams: new Map() }; C.set(cat, c); }
    c.docs++;
    for (const g of gsGrams(note)) { c.grams.set(g, (c.grams.get(g) || 0) + 1); c.toks++; T.vocab.add(g); }
    const nk = e.t.type + '|' + gsNorm(note);
    const m = T.exact.get(nk) || new Map();
    m.set(cat, (m.get(cat) || 0) + 1);
    T.exact.set(nk, m);
  }
  return T;
}
// คืน { category, prob, exact } หรือ null ถ้าไม่มั่นใจพอ
function gsCatFromNote(M, type, note) {
  if (!M || !M.text) return null;
  const T = M.text, C = T[type];
  if (!C || !C.size || gsNorm(note).length < 2) return null;
  const ex = T.exact.get(type + '|' + gsNorm(note));
  if (ex) {   // เคยจดโน้ตนี้เป๊ะ ๆ: ใช้หมวดที่ใช้บ่อยสุด
    let best = '', bn = 0, tot = 0;
    for (const [c, n] of ex) { tot += n; if (n > bn) { bn = n; best = c; } }
    return { category: best, prob: bn / tot, exact: true };
  }
  const grams = gsGrams(note), V = T.vocab.size + 1;
  let docs = 0;
  for (const c of C.values()) docs += c.docs;
  const sc = [];
  let max = -Infinity;
  for (const [cat, c] of C) {
    let s = Math.log((c.docs + 1) / (docs + C.size));
    let seen = 0;
    for (const g of grams) { const n = c.grams.get(g) || 0; if (n) seen++; s += Math.log((n + 1) / (c.toks + V)); }
    sc.push({ cat, s, seen });
    if (s > max) max = s;
  }
  let z = 0;
  for (const o of sc) { o.p = Math.exp(o.s - max); z += o.p; }
  sc.sort((a, b) => b.s - a.s);
  const top = sc[0];
  if (!top || top.seen < Math.min(2, grams.length)) return null;   // ไม่มีชิ้นไหนเคยเห็นเลย = เดามั่ว
  return { category: top.cat, prob: top.p / z, exact: false };
}

// ---------------------------------------------------------------- 3) ยอดผิดปกติ
// เทียบ log ของยอดกับค่ากลางของหมวด (robust: median + MAD) ต้องเคยจดหมวดนี้ ≥5 ครั้ง และต่างกันเกิน ~5 เท่า
function gsAmountCheck(M, type, category, amount) {
  if (!M || !category || !(amount > 0)) return null;
  const C = M.cats.get(`${type}|${category.trim()}`);
  if (!C || C.logs.length < 5) return null;
  const med = gsMedian(C.logs);
  const mad = gsMedian(C.logs.map((x) => Math.abs(x - med)));
  const r = Math.log(amount) - med;
  if (Math.abs(r) <= Math.max(Math.log(5), 4 * 1.4826 * mad)) return null;
  const typical = Math.exp(med);
  const ratio = amount / typical;
  const tens = Math.log10(ratio);
  return { typical: typical >= 100 ? Math.round(typical / 10) * 10 : typical < 1 ? Math.round(typical * 100) / 100 : Math.round(typical), high: ratio > 1,
    zeros: Math.abs(tens - Math.round(tens)) < 0.35 && Math.abs(Math.round(tens)) >= 1 };   // ห่างกัน 10/100 เท่าพอดี = น่าจะพิมพ์ศูนย์เกิน/ขาด
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { gsNorm, gsFuzzyDist, gsMatch, gsWords, gsTypicalMinute, gsExample, gsBuild, gsPredict, gsUsualTime, gsLabelInfo, gsCatFromNote, gsAmountCheck, GS_MIN_TRAIN };
}
