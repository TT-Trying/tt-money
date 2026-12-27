// ทดสอบ guess.js ด้วยข้อมูลจำลอง: node tools/guess-test.js
'use strict';
const assert = require('assert');
const I = require('../insight.js');
Object.assign(global, I);   // guess.js ใช้ insDayNum / insNoteKey แบบ global เหมือนในเบราว์เซอร์
const G = require('../guess.js');

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const p2 = (n) => String(n).padStart(2, '0');
function person(days, seed, todayYmd) {
  const r = rng(seed || 3), items = [];
  const tN = I.insDayNum(todayYmd);
  let id = 0;
  const add = (d, hm, type, amount, category, wallet, note) => items.push({ id: 'g' + id++, dateTime: `${I.insNumYmd(d)} ${hm}`, type, amount, category, wallet, note, source: 'app' });
  const jit = (h, m, spread) => { const t = h * 60 + m + Math.round((r() - 0.5) * 2 * spread); return `${p2(Math.floor(t / 60))}:${p2(t % 60)}`; };
  for (let d = tN - days; d < tN; d++) {
    const dow = (d + 4) % 7, wk = dow === 0 || dow === 6;
    if (!wk && r() < 0.9) add(d, jit(8, 30, 15), 'Expense', 55, 'กาแฟ', 'เงินสด', 'อเมริกาโน่');
    if (!wk && r() < 0.9) add(d, jit(12, 10, 20), 'Expense', 50 + Math.round(r() * 20), 'อาหาร', 'เงินสด', r() < 0.6 ? 'ข้าวมันไก่' : 'กะเพรา');
    if (wk && r() < 0.8) add(d, jit(14, 0, 60), 'Expense', 90 + Math.round(r() * 60), 'เดินทาง', 'KBank', 'Grab ไปห้าง');
    if (r() < 0.5) add(d, jit(19, 0, 40), 'Expense', 45, 'ชานม', 'TrueMoney', 'ชาไทยไข่มุก');
    if (I.insNumYmd(d).endsWith('-03')) add(d, '09:00', 'Income', 8000, 'เงินเดือน', 'KBank', 'เงินจากที่บ้าน');
  }
  return items;
}
const today = '2026-12-09';   // วันพุธ
const tN = I.insDayNum(today);
const items = person(120, 3, today);
const M = G.gsBuild(items);
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('✓', name); };
const ctx = (hm, day) => ({ day: day || tN, minute: +hm.slice(0, 2) * 60 + +hm.slice(3, 5), dow: ((day || tN) + 4) % 7 });

ok('gsNorm ตัดวรรณยุกต์/เว้นวรรค', () => {
  assert.strictEqual(G.gsNorm('แม็คโคร'), G.gsNorm('แมคโคร'));
  assert.strictEqual(G.gsNorm('Grab Food'), 'grabfood');
});
ok('fuzzy: พิมพ์ผิด/สลับตัวก็เจอ คำสั้น/ตัวเลขต้องตรง', () => {
  assert.strictEqual(G.gsFuzzyDist('lotsu', 'ซื้อของlotus', 1), 1);
  assert.strictEqual(G.gsFuzzyDist('กระเพา', G.gsNorm('ข้าวกะเพราไก่'), 2), 2);
  assert.strictEqual(G.gsMatch(G.gsWords('grab'), G.gsNorm('Grab ไปห้าง')), 0);
  assert.strictEqual(G.gsMatch(G.gsWords('garb'), G.gsNorm('Grab ไปห้าง')), 1);
  assert.strictEqual(G.gsMatch(G.gsWords('120'), G.gsNorm('ค่าข้าว 125')), -1);
  assert.strictEqual(G.gsMatch(G.gsWords('xyzw'), G.gsNorm('Grab ไปห้าง')), -1);
});
ok('เช้าวันธรรมดา = กาแฟ, เที่ยง = ข้าว, ค่ำ = ชานม', () => {
  assert.strictEqual(G.gsPredict(M, 'Expense', ctx('08:35'))[0].category, 'กาแฟ');
  assert.strictEqual(G.gsPredict(M, 'Expense', ctx('12:05'))[0].category, 'อาหาร');
  assert.strictEqual(G.gsPredict(M, 'Expense', ctx('19:20'))[0].category, 'ชานม');
});
ok('บ่ายวันเสาร์ = Grab', () => {
  const sat = tN + 3;
  assert.strictEqual(G.gsPredict(M, 'Expense', ctx('14:10', sat))[0].category, 'เดินทาง');
});
ok('คำเดาพาโน้ต ยอด กระเป๋า เวลาปกติมาด้วย', () => {
  const g = G.gsPredict(M, 'Expense', ctx('08:35'))[0];
  assert.strictEqual(g.note, 'อเมริกาโน่');
  assert.strictEqual(g.amount, 55);
  assert.strictEqual(g.wallet, 'เงินสด');
  assert.ok(g.time && Math.abs(+g.time.slice(0, 2) * 60 + +g.time.slice(3) - 510) <= 20, g.time);
});
ok('จดกาแฟวันนี้แล้ว ไม่เดากาแฟซ้ำ', () => {
  const more = items.concat([{ id: 'x', dateTime: today + ' 08:20', type: 'Expense', amount: 55, category: 'กาแฟ', wallet: 'เงินสด', note: 'อเมริกาโน่' }]);
  const g = G.gsPredict(G.gsBuild(more), 'Expense', ctx('08:40'));
  assert.notStrictEqual(g[0].category, 'กาแฟ');
});
ok('จดข้าวเที่ยงแล้ว (เมนูไหนก็ได้) ไม่เดาข้าวอีกจาน', () => {
  const more = items.concat([{ id: 'y', dateTime: today + ' 12:00', type: 'Expense', amount: 60, category: 'อาหาร', wallet: 'เงินสด', note: 'กะเพรา' }]);
  const g = G.gsPredict(G.gsBuild(more), 'Expense', ctx('12:10'));
  assert.ok(!g.some((x) => x.category === 'อาหาร'), g.map((x) => x.note).join());
});
ok('เลือกหมวดเอง = เดาเฉพาะในหมวด แม้วันนี้จดไปแล้ว', () => {
  const more = items.concat([{ id: 'z', dateTime: today + ' 08:20', type: 'Expense', amount: 55, category: 'กาแฟ', wallet: 'เงินสด', note: 'อเมริกาโน่' }]);
  const c = Object.assign(ctx('12:10'), { cat: 'กาแฟ' });
  const g = G.gsPredict(G.gsBuild(more), 'Expense', c, 1)[0];
  assert.ok(g && g.note === 'อเมริกาโน่' && g.amount === 55, JSON.stringify(g));
});
ok('รายรับเดาแยกจากรายจ่าย', () => assert.strictEqual(G.gsPredict(M, 'Income', ctx('09:00'))[0].category, 'เงินเดือน'));
ok('วัดความแม่นเองจากการทายย้อนหลัง', () => {
  console.log(`   ทายถูกอันดับ 1: ${M.hits1}/${M.tried}, ติด 3 อันดับแรก: ${M.hits3}/${M.tried}`);
  assert.ok(M.tried >= 50 && M.hits3 / M.tried > 0.6 && M.hits1 / M.tried > 0.35);
});
ok('ยิ่งจดเยอะยิ่งแม่น (เฉลี่ยหลายคน: 3 สัปดาห์ vs 4 เดือน)', () => {
  const acc = (days) => { let h = 0, t = 0; for (let s = 1; s <= 5; s++) { const m = G.gsBuild(person(days, s, today)); h += m.hits1; t += m.tried; } return h / t; };
  const a1 = acc(25), a2 = acc(120);
  console.log(`   ทายถูกอันดับ 1: ประวัติ 25 วัน ${(a1 * 100).toFixed(0)}%  ประวัติ 120 วัน ${(a2 * 100).toFixed(0)}%`);
  assert.ok(a2 >= a1);
});
ok('ข้อมูลน้อยกว่า 15 รายการ = ยังไม่เดา', () => assert.deepStrictEqual(G.gsPredict(G.gsBuild(items.slice(0, 10)), 'Expense', ctx('12:00')), []));

ok('โน้ต → หมวด: เคยจดเป๊ะ / พิมพ์ใกล้ ๆ / ไม่เคยเห็น', () => {
  assert.deepStrictEqual(G.gsCatFromNote(M, 'Expense', 'ข้าวมันไก่'), { category: 'อาหาร', prob: 1, exact: true });
  const g = G.gsCatFromNote(M, 'Expense', 'grab กลับบ้าน');
  assert.ok(g && g.category === 'เดินทาง' && g.prob > 0.6, JSON.stringify(g));
  const t = G.gsCatFromNote(M, 'Expense', 'ชาเขียวไข่มุก');
  assert.ok(t && t.category === 'ชานม', JSON.stringify(t));
  assert.strictEqual(G.gsCatFromNote(M, 'Expense', 'zzqx'), null);
});

ok('ยอดผิดปกติ: กาแฟ 5500 = ศูนย์เกิน, 60 = ปกติ, ข้าว 6 = ศูนย์ขาด', () => {
  const a = G.gsAmountCheck(M, 'Expense', 'กาแฟ', 5500);
  assert.ok(a && a.high && a.zeros && a.typical === 55, JSON.stringify(a));
  assert.strictEqual(G.gsAmountCheck(M, 'Expense', 'กาแฟ', 60), null);
  assert.strictEqual(G.gsAmountCheck(M, 'Expense', 'อาหาร', 120), null);
  const b = G.gsAmountCheck(M, 'Expense', 'อาหาร', 6);
  assert.ok(b && !b.high && b.zeros, JSON.stringify(b));
  assert.strictEqual(G.gsAmountCheck(M, 'Expense', 'หมวดใหม่', 99999), null);
});

ok('เวลาปกติ: ข้าวมันไก่ ~12:10, ทั้งหมวดกาแฟ ~08:30, Grab กระจายเกิน = ไม่มี', () => {
  const t = G.gsUsualTime(M, 'Expense', 'อาหาร', 'ข้าวมันไก่');
  assert.ok(t && Math.abs(+t.slice(0, 2) * 60 + +t.slice(3) - 730) <= 15, t);
  const c = G.gsUsualTime(M, 'Expense', 'กาแฟ', 'อื่น');
  assert.ok(c && Math.abs(+c.slice(0, 2) * 60 + +c.slice(3) - 510) <= 15, c);
  assert.strictEqual(G.gsTypicalMinute([23 * 60 + 50, 10]).minute, 0);
});

ok('ความเร็ว: สร้างโมเดลจาก 1 ปี + เดา < 80ms', () => {
  const big = person(365, 9, today);
  const t0 = process.hrtime.bigint();
  const m = G.gsBuild(big);
  G.gsPredict(m, 'Expense', ctx('12:00'));
  G.gsCatFromNote(m, 'Expense', 'grab ไปมอ');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`   ${big.length} รายการ ${ms.toFixed(1)}ms`);
  assert.ok(ms < 80);
});
ok('ความเร็ว: ค้นแบบใกล้เคียง 6,000 รายการ < 60ms', () => {
  const hay = person(365, 4, today).concat(person(365, 5, today), person(365, 6, today)).slice(0, 6000).map((t) => G.gsNorm(`${t.note} ${t.category} ${t.wallet}`));
  const w = G.gsWords('กระเพา');
  const t0 = process.hrtime.bigint();
  let n = 0;
  for (const s of hay) if (G.gsMatch(w, s) >= 0) n++;
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`   ${hay.length} รายการ เจอ ${n} ใช้ ${ms.toFixed(1)}ms`);
  assert.ok(n > 0 && ms < 60);
});

ok('gsTypicalMinute เวลาซ้ำเป๊ะ ๆ ไม่คืน spread: NaN และ gsUsualTime ทำงานได้', () => {
  for (const hm of [8 * 60, 15 * 60, 21 * 60]) {
    for (const count of [5, 10, 20]) {
      const t = G.gsTypicalMinute(new Array(count).fill(hm));
      assert.ok(t && t.minute === hm && t.spread === 0 && !Number.isNaN(t.spread), `${hm}x${count}: ${JSON.stringify(t)}`);
    }
  }
  const same = [];
  for (let i = 0; i < 16; i++) {
    same.push({ id: 's' + i, dateTime: `${I.insNumYmd(tN - 20 + i)} 08:00`, type: 'Expense', amount: 55, category: 'กาแฟ', wallet: 'เงินสด', note: 'ลาเต้', source: 'app' });
  }
  const mSame = G.gsBuild(same);
  assert.strictEqual(G.gsUsualTime(mSame, 'Expense', 'กาแฟ', 'ลาเต้'), '08:00');
});

ok('gsNorm รวมสระอำแบบแยก (นิคหิต+สระอา) ให้เท่ากับสระอำปกติ', () => {
  assert.strictEqual(G.gsNorm('น้ำมัน'), G.gsNorm('น\u0E49\u0E4D\u0E32มัน'));
  assert.strictEqual(G.gsNorm('น้ำมัน'), G.gsNorm('น\u0E4D\u0E49\u0E32มัน'));
  assert.strictEqual(G.gsNorm('คำ'), G.gsNorm('ค\u0E4D\u0E32'));
});

ok('gsExample ปฏิเสธ Infinity และวันที่ไม่มีจริงในปฏิทิน', () => {
  const base = { id: 'b', dateTime: '2026-12-01 09:00', type: 'Expense', amount: 50, category: 'อาหาร', wallet: 'เงินสด', note: 'ข้าว' };
  assert.ok(G.gsExample(base));
  assert.strictEqual(G.gsExample({ ...base, amount: Infinity }), null);
  assert.strictEqual(G.gsExample({ ...base, amount: -Infinity }), null);
  assert.strictEqual(G.gsExample({ ...base, amount: NaN }), null);
  assert.strictEqual(G.gsExample({ ...base, dateTime: '2026-13-45 09:00' }), null);
  assert.strictEqual(G.gsExample({ ...base, dateTime: '2026-02-31 09:00' }), null);
  assert.strictEqual(G.gsExample({ ...base, dateTime: '2026-04-31 09:00' }), null);
});

ok('gsPredict รับ dow ติดลบและข้อมูลก่อนปี 1970 (day = -1) โดยไม่เกิด NaN', () => {
  const neg = G.gsPredict(M, 'Expense', { day: tN, minute: 8 * 60 + 30, dow: -1 }, 3);
  assert.ok(neg.length > 0 && neg.every((g) => Number.isFinite(g.prob) && g.prob > 0));
  const pre70 = [];
  for (let i = 0; i < 16; i++) {
    pre70.push({ id: 'p' + i, dateTime: `${I.insNumYmd(-16 + i)} 08:30`, type: 'Expense', amount: 10, category: 'กาแฟ', wallet: 'เงินสด', note: 'กาแฟโบราณ', source: 'app' });
  }
  const mOld = G.gsBuild(pre70);
  const L = [...mOld.labels.values()][0];
  assert.strictEqual(L.days, 16);
  const pred = G.gsPredict(mOld, 'Expense', { day: -1, minute: 8 * 60 + 30, dow: -4 }, 3);
  assert.ok(pred.every((g) => Number.isFinite(g.prob)));
});

ok('gsAmountCheck ยอดปกติน้อยกว่า 1 บาท ไม่ปัดเหลือ 0', () => {
  const tiny = [];
  for (let i = 0; i < 6; i++) {
    tiny.push({ id: 't' + i, dateTime: `${I.insNumYmd(tN - 10 + i)} 10:00`, type: 'Expense', amount: 0.25, category: 'ค่าธรรมเนียม', wallet: 'KBank', note: 'เศษสตางค์', source: 'app' });
  }
  const mTiny = G.gsBuild(tiny);
  const chk = G.gsAmountCheck(mTiny, 'Expense', 'ค่าธรรมเนียม', 25);
  assert.ok(chk && chk.high && chk.typical === 0.25, JSON.stringify(chk));
});

console.log(`\nผ่าน ${pass} ข้อ`);
