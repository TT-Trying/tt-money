// ทดสอบ insight.js ด้วยข้อมูลจำลอง: node tools/insight-test.js
// สร้างคนสมมุติที่มีบิลประจำ + นิสัยใช้เงิน (เสาร์อาทิตย์ใช้เยอะ) แล้วเช็คว่า
//   1) หาบิลประจำเจอ และไม่เอากาแฟ/ข้าวมานับเป็นบิล
//   2) ยิ่งมีประวัติยาว การทายย้อนหลังยิ่งคลาดน้อยลง (ยิ่งจดเยอะยิ่งแม่น)
'use strict';
const assert = require('assert');
const I = require('../insight.js');

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const ymd = (n) => I.insNumYmd(n);
function person(months, today, seed) {
  const r = rng(seed || 7), items = [];
  const tN = I.insDayNum(today);
  const start = tN - Math.round(months * 30.4);
  let id = 0;
  const add = (day, type, amount, category, wallet, note, toWallet) =>
    items.push({ id: 'x' + id++, dateTime: ymd(day) + ' 12:00', type, amount: Math.round(amount), category, wallet, toWallet: toWallet || '', note });
  for (let d = start; d <= tN; d++) {
    const dow = I.insDow(d), dom = +ymd(d).slice(8, 10);
    const wk = dow === 0 || dow === 6;
    // ใช้จ่ายทั่วไป: วันธรรมดา ~120 เสาร์อาทิตย์ ~350
    if (r() < 0.9) add(d, 'Expense', 40 + r() * 40, 'อาหาร', 'เงินสด', ['ข้าวมันไก่', 'ก๋วยเตี๋ยว', 'กะเพรา'][Math.floor(r() * 3)]);
    if (r() < 0.6) add(d, 'Expense', 55, 'กาแฟ', 'เงินสด', 'อเมริกาโน่');
    if (wk) add(d, 'Expense', 150 + r() * 200, 'เที่ยว', 'KBank', 'เดินห้าง');
    if (r() < 0.01) add(d, 'Expense', 2500, 'ของใช้', 'KBank', 'ของก้อนใหญ่');
    // บิล/รายรับประจำ
    if (dom === 5) add(d, 'Expense', 599, 'ค่าเน็ต', 'KBank', `3BB ${['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][+ymd(d).slice(5, 7) - 1]}`);
    if (dom === 12) add(d, 'Expense', 159, 'Subscriptions', 'TrueMoney', 'Spotify');
    if (dom === 1) add(d, 'Expense', 4500, 'ค่าห้องรายเดือน', 'KBank', '');
    if (dom === 25) add(d, 'Income', 15000, 'เงินเดือน', 'KBank', 'เงินจากที่บ้าน');
    if (dom === 26) add(d, 'Transfer', 2000, 'ออม', 'KBank', 'เก็บเงิน', 'เงินเก็บ');
  }
  return items;
}

const today = '2026-12-09';
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('✓', name); };

ok('noteKey ตัดชื่อเดือน/ตัวเลข', () => {
  assert.strictEqual(I.insNoteKey('3BB ธ.ค.'), I.insNoteKey('3BB พ.ย. 2569'));
  assert.strictEqual(I.insNoteKey('ค่าเน็ต เดือน มกราคม'), I.insNoteKey('ค่าเน็ต'));
  assert.strictEqual(I.insNoteKey('Netflix Dec'), 'netflix');
});

ok('ชื่อที่โชว์ตัดชื่อเดือน/ปี', () => {
  assert.strictEqual(I.insCleanName('AIS พ.ย. 2569'), 'AIS');
  assert.strictEqual(I.insCleanName('Netflix Dec'), 'Netflix');
});

ok('รายการเก่าโดด ๆ ห่างไปนาน ไม่ถูกนับเป็นวันว่าง', () => {
  const recent = person(1, today, 5);
  const lone = [{ id: 'old', dateTime: '2026-08-01 12:00', type: 'Expense', amount: 50, category: 'อาหาร', wallet: 'เงินสด', note: 'x' }];
  const a = I.insForecast(I.insRows(recent, []), today, 0), b = I.insForecast(I.insRows(lone.concat(recent), []), today, 0);
  assert.strictEqual(a.days, b.days);
  assert.strictEqual(a.disc, b.disc);
});

ok('dow: 2026-12-06 เป็นวันอาทิตย์', () => assert.strictEqual(I.insDow(I.insDayNum('2026-12-06')), 0));

const items = person(8, today);
const rows = I.insRows(items, ['เงินเก็บ']);
ok('โอนเข้าเงินเก็บนับเป็นเงินออก', () => {
  const t = rows.find((r) => r.type === 'Transfer');
  assert.ok(t && t.delta === -2000);
});

const rec = I.insRecurring(rows, today);
ok('เจอบิลประจำครบ และไม่เอากาแฟ/ข้าว/เดินห้างมานับ', () => {
  const names = rec.map((r) => r.cat).sort();
  assert.deepStrictEqual(names, ['Subscriptions', 'ค่าห้องรายเดือน', 'ค่าเน็ต', 'ออม', 'เงินเดือน'].sort());
  for (const r of rec) assert.ok(r.conf > 0.9, r.name + ' conf ' + r.conf.toFixed(2));
});
ok('สถานะเดือนนี้ (วันที่ 9): ค่าห้อง/ค่าเน็ตจ่ายแล้ว, Spotify อีก 3 วัน, เงินเดือนวันที่ 25', () => {
  const by = Object.fromEntries(rec.map((r) => [r.cat, r]));
  assert.ok(by['ค่าห้องรายเดือน'].paid && by['ค่าเน็ต'].paid);
  assert.ok(!by.Subscriptions.paid && by.Subscriptions.daysUntil === 3 && by.Subscriptions.amount === 159);
  assert.ok(!by['เงินเดือน'].paid && by['เงินเดือน'].dueYmd === '2026-12-25');
});

ok('ข้อมูล 2 เดือน ความมั่นใจต่ำกว่า 8 เดือน', () => {
  const r2 = I.insRecurring(I.insRows(person(2.3, today), ['เงินเก็บ']), today).find((r) => r.cat === 'ค่าเน็ต');
  const r8 = rec.find((r) => r.cat === 'ค่าเน็ต');
  assert.ok(r2 && r2.conf < r8.conf, `${r2 && r2.conf} < ${r8.conf}`);
});

ok('บิลที่เลิกจ่ายแล้ว ความมั่นใจตก', () => {
  const cut = I.insDayNum('2026-09-01');
  const stopped = person(8, today).filter((t) => !(t.category === 'Subscriptions' && I.insDayNum(t.dateTime.slice(0, 10)) > cut));
  const r = I.insRecurring(I.insRows(stopped, ['เงินเก็บ']), today).find((x) => x.cat === 'Subscriptions');
  assert.ok(!r || r.conf < I.INS_TRUST, 'conf ' + (r && r.conf));
});

const fc = I.insForecast(rows, today, 20000);
ok('คาดการณ์: หักบิลที่ยังไม่จ่าย บวกเงินเดือนที่รอเข้า', () => {
  assert.ok(!fc.learning);
  assert.strictEqual(fc.billsSum, 2159);   // Spotify 159 + โอนเข้าเงินเก็บวันที่ 26 (ค่าห้อง/ค่าเน็ตจ่ายแล้ว)
  assert.strictEqual(fc.incomeSum, 15000);
  assert.ok(Math.abs(fc.end - (20000 - 2159 + 15000 - fc.disc)) < 0.01);
});
ok('กด "ไม่ใช่บิล": ไม่หักในคาดการณ์ ไปนับเป็นใช้จ่ายทั่วไปแทน และเอาคืนได้', () => {
  const sp = rec.find((r) => r.cat === 'Subscriptions');
  const f2 = I.insForecast(rows, today, 20000, [sp.key]);
  assert.ok(!f2.rec.some((r) => r.key === sp.key));
  assert.deepStrictEqual(f2.hidden, [{ key: sp.key, name: sp.name }]);
  assert.strictEqual(f2.billsSum, 2000);
  assert.ok(f2.disc > fc.disc);   // Spotify กลายเป็นค่าใช้จ่ายทั่วไป
});
ok('เรียนรู้ว่าเสาร์อาทิตย์ใช้เยอะกว่าวันธรรมดา', () => {
  const w = fc.weekday;
  assert.ok(w[6] > 1.5 * w[3] && w[0] > 1.5 * w[2], w.map((v) => v.toFixed(2)).join(' '));
});
ok('ใช้จ่ายทั่วไปต่อวันใกล้ความจริง (~160/วัน)', () => {
  // ค่าคาดหมาย: อาหาร 0.9*60 + กาแฟ 0.6*55 + เสาร์อาทิตย์ 250*2/7 ≈ 54+33+71 = 158 (+ของก้อนใหญ่ที่ถูกตัดยอด)
  const avg = fc.fit.f.reduce((s, v) => s + v, 0) / 7;
  assert.ok(avg > 130 && avg < 200, 'avg ' + avg.toFixed(1));
});

ok('ยิ่งมีประวัติยาว ทายย้อนหลังยิ่งแม่น (เฉลี่ยหลายคน)', () => {
  const errAt = (months) => {
    let s = 0;
    for (let seed = 1; seed <= 6; seed++) s += I.insForecast(I.insRows(person(months, today, seed), ['เงินเก็บ']), today, 0).tune.err;
    return s / 6;
  };
  const e3 = errAt(3), e10 = errAt(10);
  console.log(`   คลาดเฉลี่ย: ประวัติ 3 เดือน ±${(e3 * 100).toFixed(1)}%  ประวัติ 10 เดือน ±${(e10 * 100).toFixed(1)}%`);
  assert.ok(e10 <= e3 + 0.01);
});

ok('ข้อมูลน้อยกว่า 7 วัน = กำลังเรียนรู้', () => {
  const f = I.insForecast(I.insRows(person(0.1, today), []), today, 1000);
  assert.ok(f.learning);
});

ok('ความเร็ว: ประวัติ 12 เดือน < 50ms', () => {
  const big = I.insRows(person(12, today, 3), ['เงินเก็บ']);
  const t0 = process.hrtime.bigint();
  I.insForecast(big, today, 0);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`   ${big.length} รายการ ใช้เวลา ${ms.toFixed(1)}ms`);
  assert.ok(ms < 50);
});

ok('insCleanName ไม่ตัดชื่อร้านที่ขึ้นต้นเหมือนชื่อเดือน แต่ยังตัดชื่อเดือนจริง', () => {
  assert.strictEqual(I.insCleanName('Market'), 'Market');
  assert.strictEqual(I.insCleanName('Decathlon'), 'Decathlon');
  assert.strictEqual(I.insCleanName('Maybelline'), 'Maybelline');
  assert.strictEqual(I.insCleanName('Junior'), 'Junior');
  assert.strictEqual(I.insCleanName('Novel'), 'Novel');
  assert.strictEqual(I.insCleanName('Decathlon Jan 2026'), 'Decathlon');
  assert.strictEqual(I.insCleanName('Market March'), 'Market');
  assert.strictEqual(I.insCleanName('Novel ธ.ค.'), 'Novel');
});

ok('insRows ปฏิเสธ Infinity และวันที่ไม่มีจริงในปฏิทิน', () => {
  const bad = [
    { id: '1', dateTime: '2026-12-01 12:00', type: 'Expense', amount: Infinity, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '2', dateTime: '2026-12-01 12:00', type: 'Expense', amount: -Infinity, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '3', dateTime: '2026-12-01 12:00', type: 'Expense', amount: NaN, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '4', dateTime: '2026-13-45 12:00', type: 'Expense', amount: 100, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '5', dateTime: '2026-02-31 12:00', type: 'Expense', amount: 100, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '6', dateTime: '2026-04-31 12:00', type: 'Expense', amount: 100, category: 'อาหาร', wallet: 'เงินสด', note: '' },
    { id: '7', dateTime: '2026-12-02 12:00', type: 'Expense', amount: 100, category: 'อาหาร', wallet: 'เงินสด', note: 'ถูกต้อง' }
  ];
  const r = I.insRows(bad, []);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].id, '7');
});

ok('จดห่าง ๆ (sparse logger): insCap ไม่ยุบเป็น 0 และคาดการณ์ไม่เป็น 0', () => {
  const tN = I.insDayNum(today);
  const sparse = [];
  for (let i = 0; i < 4; i++) {
    sparse.push({ id: 'sp' + i, dateTime: ymd(tN - 28 + i * 9) + ' 12:00', type: 'Expense', amount: 500, category: 'ของใช้', wallet: 'เงินสด', note: 'ซื้อของ' });
  }
  const sRows = I.insRows(sparse, []);
  const x = I.insDaily(sRows, new Set(), tN - 28, tN);
  assert.ok(I.insCap(x, 28) > 0);
  const f = I.insForecast(sRows, today, 5000);
  assert.ok(!f.learning && f.disc > 0, JSON.stringify({ learning: f.learning, disc: f.disc }));
});

ok('หยุดจดเกิน 21 วันล่าสุด = เข้าโหมดกำลังเรียนรู้', () => {
  const stale = person(2, '2026-11-10', 11);
  const f = I.insForecast(I.insRows(stale, ['เงินเก็บ']), today, 10000);   // ห่าง 29 วัน
  assert.strictEqual(f.learning, true);
  assert.strictEqual(f.days, 0);
});

ok('รายการประจำที่ความมั่นใจ 0.5–0.6 (ยังไม่เชื่อเต็มที่) ยังนับในใช้จ่ายทั่วไปและไม่หักใน billPaidToday', () => {
  const tN = I.insDayNum(today);
  const baseItems = [];
  for (let d = tN - 40; d <= tN; d++) {
    baseItems.push({ id: 'd' + d, dateTime: ymd(d) + ' 12:00', type: 'Expense', amount: 100, category: 'อาหาร', wallet: 'เงินสด', note: 'ข้าว' });
  }
  // จ่าย 2 เดือนที่แล้ว (ต.ค. วันที่ 8, พ.ย. วันที่ 10 → conf ≈ 0.57 อยู่ระหว่าง 0.5–0.6) และจ่ายวันนี้ด้วย
  const shaky = [
    { id: 'u1', dateTime: '2026-10-08 12:00', type: 'Expense', amount: 600, category: 'ช้อปปิ้ง', wallet: 'KBank', note: 'ซื้อของใช้' },
    { id: 'u2', dateTime: '2026-11-10 12:00', type: 'Expense', amount: 600, category: 'ช้อปปิ้ง', wallet: 'KBank', note: 'ซื้อของใช้' },
    { id: 'u3', dateTime: today + ' 12:00', type: 'Expense', amount: 600, category: 'ช้อปปิ้ง', wallet: 'KBank', note: 'ซื้อของใช้' }
  ];
  const rowsWith = I.insRows(baseItems.concat(shaky), []);
  const rShaky = I.insRecurring(rowsWith, today).find((r) => r.cat === 'ช้อปปิ้ง');
  assert.ok(rShaky && rShaky.conf >= 0.5 && rShaky.conf < I.INS_TRUST, 'expected 0.5 <= conf < 0.6, got ' + (rShaky && rShaky.conf));
  const f1 = I.insForecast(rowsWith, today, 10000);
  const fNotBill = I.insForecast(rowsWith, today, 10000, [rShaky.key]);
  assert.strictEqual(f1.billPaidToday, 0);
  assert.strictEqual(f1.billsSum, 0);
  assert.strictEqual(f1.disc, fNotBill.disc);   // ยังนับอยู่ใน insDaily เหมือนใช้จ่ายทั่วไป ไม่หายไปทั้งสองทาง
});

ok('บิลวันที่ 1 ที่จ่ายก่อนกำหนดวันที่ 30 ยังทายวันครบกำหนดเป็นวันที่ 1 (ไม่เพี้ยนเป็น 31)', () => {
  const rent = [
    { id: 'r1', dateTime: '2026-08-01 09:00', type: 'Expense', amount: 4500, category: 'ค่าห้อง', wallet: 'KBank', note: 'ค่าเช่า' },
    { id: 'r2', dateTime: '2026-09-01 09:00', type: 'Expense', amount: 4500, category: 'ค่าห้อง', wallet: 'KBank', note: 'ค่าเช่า' },
    { id: 'r3', dateTime: '2026-10-01 09:00', type: 'Expense', amount: 4500, category: 'ค่าห้อง', wallet: 'KBank', note: 'ค่าเช่า' },
    { id: 'r4', dateTime: '2026-11-30 09:00', type: 'Expense', amount: 4500, category: 'ค่าห้อง', wallet: 'KBank', note: 'ค่าเช่า' }
  ];
  const recRent = I.insRecurring(I.insRows(rent, []), today).find((r) => r.cat === 'ค่าห้อง');
  assert.ok(recRent && recRent.dom === 1 && recRent.dueYmd === '2026-12-01', JSON.stringify(recRent));
});

console.log(`\nผ่าน ${pass} ข้อ`);
