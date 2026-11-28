// TT Money: ท้องฟ้าตามจริง (คำนวณในเครื่องทั้งหมด ไม่ใช้เน็ต แต่ละสูตรใช้เวลาระดับไมโครวินาที)
//   ดวงจันทร์ (ข้างขึ้นข้างแรม, ระยะห่าง → ซูเปอร์มูน), ดาวเคราะห์ (วงโคจร Kepler), พระอาทิตย์ขึ้น/ตก (กรุงเทพฯ),
//   ฝนดาวตก (ตารางวันที่), กลุ่มดาวประจำเดือน (ตาราง)
// ไฟล์นี้โหลดก่อน app.js  ฟังก์ชันที่ app.js ใช้: moonText, skyTonight, updateSky, meteor, meteorChance
'use strict';

const RAD = Math.PI / 180;
const sinD = (x) => Math.sin(x * RAD);
const cosD = (x) => Math.cos(x * RAD);
const norm360 = (x) => ((x % 360) + 360) % 360;
const norm180 = (x) => { const v = norm360(x); return v > 180 ? v - 360 : v; };
const daysJ2000 = (date) => date.getTime() / 86400000 - 10957.5;   // วันนับจาก 1 ม.ค. 2000 เที่ยงวัน UTC
const BKK = { lat: 13.7563, lon: 100.5018 };                        // ใช้กรุงเทพฯ (ทั้งประเทศต่างกันไม่เกิน ~20 นาที)

// ---------- ดวงจันทร์ ----------
// สูตรย่อของตำแหน่งดวงอาทิตย์/ดวงจันทร์ (Meeus) ตรวจกับวันสุริยุปราคา/จันทรุปราคาจริงแล้ว
// elong = มุมห่างจากดวงอาทิตย์ 0° = เดือนมืด, 180° = เต็มดวง   สว่าง = (1 − cos elong) / 2
// ค่ำ นับประมาณจากมุม (1 ค่ำ ≈ 12.19°) ปฏิทินจันทรคติไทยคิดด้วยสูตรของตัวเอง อาจต่างได้ ±1 วัน
function moonPhase(date) {
  const d = daysJ2000(date);
  const M = 357.5291 + 0.98560028 * d;
  const sun = 280.4665 + 0.98564736 * d + 1.915 * sinD(M) + 0.02 * sinD(2 * M);
  const Mm = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d, D = 297.8502 + 12.190749 * d;
  const moon = 218.316 + 13.176396 * d + 6.289 * sinD(Mm) + 1.274 * sinD(2 * D - Mm) + 0.658 * sinD(2 * D)
    + 0.214 * sinD(2 * Mm) - 0.186 * sinD(M) - 0.114 * sinD(2 * F);
  const dist = 385000.56 - 20905.355 * cosD(Mm) - 3699.111 * cosD(2 * D - Mm) - 2955.968 * cosD(2 * D)
    - 569.925 * cosD(2 * Mm) + 48.888 * cosD(M) + 246.158 * cosD(2 * D - 2 * Mm) - 152.138 * cosD(2 * D - M - Mm)
    - 170.733 * cosD(2 * D + Mm) - 204.586 * cosD(2 * D - M) - 129.62 * cosD(Mm - M) + 108.743 * cosD(D) + 104.755 * cosD(Mm + M);
  const elong = norm360(moon - sun);
  const lit = (1 - cosD(elong)) / 2;
  const waxing = elong < 180;
  const kham = Math.min(15, Math.max(1, Math.floor((waxing ? elong : elong - 180) / 12.19) + 1));
  return { elong, lit, waxing, kham, dist };
}
const MOON_MEAN_KM = 384400;
const SUPERMOON_KM = 362500;   // เต็มดวงที่ใกล้กว่านี้ = ซูเปอร์มูน (ตามที่สื่อใช้กันทั่วไป)
function moonText(date) {
  const m = moonPhase(date), pct = Math.round(m.lit * 100);
  if (m.lit >= 0.985) return m.dist < SUPERMOON_KM ? 'คืนนี้ซูเปอร์มูน' : 'คืนนี้พระจันทร์เต็มดวง';
  if (m.lit <= 0.015) return 'คืนนี้เดือนมืด';
  return `${m.waxing ? 'ข้างขึ้น' : 'ข้างแรม'} ${m.kham} ค่ำ · สว่าง ${pct}%`;
}
// เต็มดวงครั้งถัด ๆ ไป: เดาจากมุม แล้วขยับเข้าหาจุด 180° อีก 3 รอบ (แม่นระดับนาที)
function nextFullMoons(from, count) {
  const out = [];
  let t = from.getTime() + (norm360(180 - moonPhase(from).elong) / 12.19) * 86400000;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) t += (norm180(180 - moonPhase(new Date(t)).elong) / 12.19) * 86400000;
    const date = new Date(t);
    out.push({ date, dist: moonPhase(date).dist });
    t += 29.53 * 86400000;
  }
  return out;
}

// ---------- ดาวเคราะห์ ----------
// ค่าวงโคจรโดยประมาณของ JPL (ใช้ได้ปี 1800-2050) : a, e, I, L, ϖ (ลองจิจูดจุดใกล้ดวงอาทิตย์), Ω + อัตราเปลี่ยนต่อศตวรรษ
const PLANETS = {
  mercury: { th: 'ดาวพุธ', el: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], rt: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
  venus: { th: 'ดาวศุกร์', el: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], rt: [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418] },
  earth: { th: 'โลก', el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], rt: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0] },
  mars: { th: 'ดาวอังคาร', el: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], rt: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
  jupiter: { th: 'ดาวพฤหัส', el: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], rt: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] },
  saturn: { th: 'ดาวเสาร์', el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], rt: [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] }
};
const PLANET_NOTE = {
  mercury: 'อยู่ต่ำใกล้ขอบฟ้า หายากหน่อย',
  venus: 'สว่างที่สุดรองจากดวงจันทร์ เห็นชัดแม้ในเมือง',
  mars: 'สีส้มแดง',
  jupiter: 'สว่างมาก เห็นชัดแม้ในเมือง',
  saturn: 'สีเหลืองนวล ส่องกล้องจะเห็นวงแหวน'
};
// ตำแหน่งรอบดวงอาทิตย์ (หน่วย AU, ระนาบสุริยวิถี) ของดาวทุกดวง ณ เวลานั้น
function helio(date) {
  const T = daysJ2000(date) / 36525, out = {};
  for (const [k, p] of Object.entries(PLANETS)) {
    const [a, e, I, L, w, O] = p.el.map((v, i) => v + p.rt[i] * T);
    const M = norm180(L - w), om = w - O;
    let E = M + (e / RAD) * sinD(M);
    for (let i = 0; i < 6; i++) E -= (E - (e / RAD) * sinD(E) - M) / (1 - e * cosD(E));   // สมการ Kepler
    const xp = a * (cosD(E) - e), yp = a * Math.sqrt(1 - e * e) * sinD(E);
    const x = (cosD(om) * cosD(O) - sinD(om) * sinD(O) * cosD(I)) * xp + (-sinD(om) * cosD(O) - cosD(om) * sinD(O) * cosD(I)) * yp;
    const y = (cosD(om) * sinD(O) + sinD(om) * cosD(O) * cosD(I)) * xp + (-sinD(om) * sinD(O) + cosD(om) * cosD(O) * cosD(I)) * yp;
    out[k] = { x, y, lon: norm360(Math.atan2(y, x) / RAD) };
  }
  return out;
}
// มองจากโลก: ดาวห่างจากดวงอาทิตย์กี่องศา (+ = ทางตะวันออกของดวงอาทิตย์ = เห็นตอนหัวค่ำ, − = เห็นตอนเช้ามืด)
function planetsSeen(date) {
  const h = helio(date), E = h.earth, sunLon = norm360(E.lon + 180);
  return ['mercury', 'venus', 'mars', 'jupiter', 'saturn'].map((k) => {
    const lon = norm360(Math.atan2(h[k].y - E.y, h[k].x - E.x) / RAD);
    const e = norm180(lon - sunLon), ae = Math.abs(e);
    let when = null;
    if (ae >= 18) {
      if (ae > 150) when = 'เห็นได้เกือบทั้งคืน';
      else if (e > 0) when = ae < 90 ? 'หัวค่ำ ฟ้าทิศตะวันตก' : 'หัวค่ำถึงดึก';
      else when = ae < 90 ? 'เช้ามืด ฟ้าทิศตะวันออก' : 'ดึกถึงเช้ามืด';
    }
    return { key: k, th: PLANETS[k].th, elong: e, when, note: PLANET_NOTE[k] };
  });
}

// ---------- พระอาทิตย์ขึ้น/ตก (สมการ sunrise แบบมาตรฐาน, คลาดไม่เกิน ~1-2 นาที) ----------
function sunTimes(date, loc = BKK) {
  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const n = Math.round(daysJ2000(noon) + loc.lon / 360);   // เลขวันของวันนั้น (เที่ยงตามดวงอาทิตย์ที่ลองจิจูดนี้)
  const J = n - loc.lon / 360;
  const M = norm360(357.5291 + 0.98560028 * J);
  const C = 1.9148 * sinD(M) + 0.02 * sinD(2 * M) + 0.0003 * sinD(3 * M);
  const lam = norm360(M + C + 180 + 102.9372);
  const transit = 2451545.0 + J + 0.0053 * sinD(M) - 0.0069 * sinD(2 * lam);
  const dec = Math.asin(sinD(lam) * sinD(23.4397)) / RAD;
  const w0 = Math.acos((sinD(-0.833) - sinD(loc.lat) * sinD(dec)) / (cosD(loc.lat) * cosD(dec))) / RAD;
  const toDate = (jd) => new Date((jd - 2440587.5) * 86400000);
  return { rise: toDate(transit - w0 / 360), set: toDate(transit + w0 / 360) };
}

// ---------- ฝนดาวตก (คืนที่มากที่สุดแต่ละปี: [เดือน, วันที่ของหัวค่ำคืนนั้น]) ----------
const SHOWERS = [
  { th: 'ควอดรานติดส์', en: 'Quadrantids', m: 0, d: 3, zhr: 110, best: 'ช่วงเช้ามืด' },
  { th: 'ไลริดส์', en: 'Lyrids', m: 3, d: 22, zhr: 18, best: 'หลังเที่ยงคืน' },
  { th: 'อีตาอควอริดส์', en: 'Eta Aquariids', m: 4, d: 5, zhr: 50, best: 'เช้ามืด ทิศตะวันออก' },
  { th: 'เพอร์เซอิดส์', en: 'Perseids', m: 7, d: 12, zhr: 100, best: 'หลังเที่ยงคืน ทิศตะวันออกเฉียงเหนือ' },
  { th: 'โอไรออนิดส์', en: 'Orionids', m: 9, d: 21, zhr: 20, best: 'หลังเที่ยงคืน ทิศตะวันออก' },
  { th: 'ลีโอนิดส์', en: 'Leonids', m: 10, d: 17, zhr: 15, best: 'หลังเที่ยงคืน ทิศตะวันออก' },
  { th: 'เจมินิดส์', en: 'Geminids', m: 11, d: 13, zhr: 150, best: 'ตั้งแต่ 3 ทุ่มเป็นต้นไป' }
];
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function showerInfo(now) {
  const today = dayStart(now).getTime();
  let tonight = null, next = null;
  for (const y of [now.getFullYear(), now.getFullYear() + 1]) {
    for (const s of SHOWERS) {
      const peak = new Date(y, s.m, s.d), diff = Math.round((peak.getTime() - today) / 86400000);
      if (Math.abs(diff) <= 1 && !tonight) tonight = { ...s, peak, diff };
      if (diff > 1 && (!next || diff < next.days)) next = { ...s, peak, days: diff };
    }
  }
  // แสงจันทร์ตอนตี 1 ของคืนที่มากที่สุด (ถ้าสว่างมาก จะกลบดาวตกดวงเล็ก ๆ)
  const moonAt = (s) => { const t = new Date(s.peak); t.setDate(t.getDate() + 1); t.setHours(1); return moonPhase(t).lit; };
  if (tonight) tonight.moon = moonAt(tonight);
  if (next) next.moon = moonAt(next);
  return { tonight, next };
}

// ---------- กลุ่มดาวเด่นตอน 3 ทุ่มของแต่ละเดือน (ที่ละติจูดไทย) ----------
// ดาว: [x, y, ขนาด, สี?]  เส้น: คู่ลำดับดาว  ภาพวาดย่อให้จำรูปร่างได้ ไม่ได้วัดมุมจริงทุกดวง
const CONSTS = {
  orion: { th: 'นายพราน (Orion)', tip: 'คนไทยเรียกดาวไถ: ดาว 3 ดวงเรียงกันตรงเข็มขัด หาง่ายที่สุดบนฟ้าหน้าหนาว', where: 'ทิศตะวันออก ตอนหัวค่ำ',
    box: [100, 120], stars: [[25, 22, 3.2, '#FFB27A'], [72, 27, 2.4], [48, 10, 1.6], [40, 62, 2.2], [50, 58, 2.2], [60, 54, 2.2], [32, 102, 2.2], [76, 98, 3.2, '#BFD8FF']],
    lines: [[0, 2], [2, 1], [0, 3], [1, 5], [3, 4], [4, 5], [3, 6], [5, 7]] },
  canis: { th: 'สุนัขใหญ่ (Canis Major)', tip: 'มีดาวซิริอุส ดาวฤกษ์ที่สว่างที่สุดบนท้องฟ้า ลากเส้นตามดาวไถลงไปทางซ้ายจะเจอ', where: 'ทิศตะวันออกเฉียงใต้ ตอนหัวค่ำ',
    box: [100, 110], stars: [[34, 18, 3.6, '#CFE2FF'], [12, 12, 1.8], [52, 62, 2.4], [42, 96, 2.2], [82, 74, 2], [24, 84, 1.7]],
    lines: [[1, 0], [0, 2], [2, 3], [2, 4], [3, 5]] },
  leo: { th: 'สิงโต (Leo)', tip: 'ดาวเรียงเป็นรูปเคียว (เครื่องหมาย ? กลับด้าน) คือหัวสิงโต ดาวสว่างด้านล่างคือเรกูลัส', where: 'ทิศตะวันออก ตอนหัวค่ำ',
    box: [140, 80], stars: [[30, 64, 3, '#D6E6FF'], [28, 46, 1.6], [36, 33, 2.4], [30, 21, 1.6], [40, 10, 1.6], [53, 13, 1.8], [100, 32, 2], [132, 48, 2.4], [98, 54, 1.8]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [6, 7], [7, 8], [8, 0], [6, 8]] },
  dipper: { th: 'ดาวจระเข้ (Big Dipper)', tip: 'ดาว 7 ดวงรูปกระบวย คนไทยมองเป็นจระเข้ ดาวคู่ปลายกระบวยชี้ไปหาดาวเหนือ', where: 'ทิศเหนือ ตอนหัวค่ำ',
    box: [150, 80], stars: [[8, 40, 2.2], [30, 28, 2.2], [52, 30, 2.2], [74, 38, 2], [78, 62, 2.2], [120, 66, 2.2], [122, 36, 2.4]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  scorpius: { th: 'แมงป่อง (Scorpius)', tip: 'ดาวสีแดงกลางตัวคือแอนทาเรส หัวใจของแมงป่อง หางโค้งงอเป็นตะขอ', where: 'ทิศใต้ ตอนหัวค่ำ',
    box: [140, 110], stars: [[104, 8, 1.8], [114, 22, 2.2], [108, 38, 1.8], [88, 44, 3.2, '#FF9A6A'], [76, 56, 1.8], [70, 70, 1.8], [68, 84, 1.8], [74, 96, 1.8], [88, 103, 1.8], [102, 99, 2], [110, 88, 2.2]],
    lines: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10]] },
  sagittarius: { th: 'คนยิงธนู (Sagittarius)', tip: 'ดาว 8 ดวงเรียงเป็นรูปกาน้ำชา ใจกลางทางช้างเผือกอยู่เหนือพวยกาพอดี', where: 'ทิศใต้ ตอนหัวค่ำ',
    box: [120, 90], stars: [[32, 28, 2], [52, 12, 2], [70, 28, 2.2], [72, 62, 2.4], [32, 64, 2.2], [12, 32, 1.8], [12, 58, 2], [100, 40, 2]],
    lines: [[0, 1], [1, 2], [0, 2], [0, 4], [2, 3], [3, 4], [5, 0], [6, 4], [5, 6], [2, 7], [7, 3]] },
  pegasus: { th: 'ม้าบิน (Pegasus)', tip: 'ดาว 4 ดวงเป็นสี่เหลี่ยมใหญ่ ใช้เป็นจุดหาดาราจักรแอนโดรเมดาที่อยู่ข้าง ๆ', where: 'กลางฟ้าค่อนไปทางใต้ ตอนหัวค่ำ',
    box: [150, 100], stars: [[24, 78, 2.4], [26, 30, 2.4], [84, 22, 2.4], [86, 76, 2.2], [8, 94, 1.6], [112, 15, 2], [140, 8, 2.2]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [2, 5], [5, 6]] },
  pleiades: { th: 'ดาวลูกไก่ (Pleiades)', tip: 'กระจุกดาวเล็ก ๆ ราว 7 ดวงอยู่ชิดกัน นิทานไทยเล่าว่าเป็นลูกไก่ที่กระโดดตามแม่ไก่ขึ้นไปบนฟ้า', where: 'ทิศตะวันออก ตอนหัวค่ำ',
    box: [90, 60], stars: [[20, 30, 2.4, '#D3E4FF'], [33, 21, 2], [38, 35, 2.6, '#D3E4FF'], [48, 25, 2], [58, 37, 2.2], [52, 48, 1.8], [30, 46, 1.6]],
    lines: [] }
};
const CONST_BY_MONTH = ['orion', 'canis', 'leo', 'leo', 'dipper', 'scorpius', 'scorpius', 'scorpius', 'sagittarius', 'pegasus', 'pleiades', 'orion'];
const constellationOf = (date) => CONSTS[CONST_BY_MONTH[date.getMonth()]];
function constSvg(c) {
  const [w, hgt] = c.box;
  const lines = c.lines.map(([a, b]) => `M${c.stars[a][0]} ${c.stars[a][1]}L${c.stars[b][0]} ${c.stars[b][1]}`).join('');
  const dots = c.stars.map(([x, y, r, col]) => `<circle cx="${x}" cy="${y}" r="${r}"${col ? ` style="fill:${col}"` : ''}/>`).join('');
  return `<svg viewBox="-6 -6 ${w + 12} ${hgt + 12}" fill="currentColor" stroke="currentColor" aria-hidden="true">`
    + (lines ? `<path d="${lines}" fill="none" stroke-width="1" stroke-opacity=".45" stroke-dasharray="2 4" stroke-linecap="round"/>` : '')
    + dots + '</svg>';
}

// ---------- สรุป "ท้องฟ้าคืนนี้" (จำไว้ทั้งวัน คำนวณใหม่เมื่อข้ามวัน) ----------
let tonightMemo = null;
function skyTonight(now) {
  const key = now.toDateString();
  if (tonightMemo && tonightMemo.key === key) return tonightMemo.v;
  // "คืนนี้" = 3 ทุ่ม ถ้าเลยเที่ยงคืนแล้วแต่ยังไม่เช้า ใช้เวลาตอนนี้
  const ref = now.getHours() < 6 ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21);
  const m = moonPhase(ref);
  const toFull = norm360(180 - m.elong) / 12.19, toNew = norm360(360 - m.elong) / 12.19;
  const fulls = nextFullMoons(now, 14);
  const nextSuper = fulls.find((f) => f.dist < SUPERMOON_KM);
  const v = {
    moon: m,
    moonCount: m.waxing ? { full: true, days: Math.round(toFull) } : { full: false, days: Math.round(toNew) },
    superTonight: m.lit >= 0.97 && m.dist < SUPERMOON_KM,
    bigger: Math.round((MOON_MEAN_KM / m.dist - 1) * 100),
    nextSuper,
    sun: sunTimes(now),
    planets: planetsSeen(ref),
    helio: helio(ref),
    showers: showerInfo(now),
    constellation: constellationOf(now)
  };
  tonightMemo = { key, v };
  return v;
}

// ---------- วาดของบนท้องฟ้าให้ตรงกับคืนนี้ (แตะ DOM เฉพาะตอนค่าเปลี่ยน) ----------
const setAttr = (el, k, v) => { if (el && el.getAttribute(k) !== v) el.setAttribute(k, v); };
// ดวงจันทร์: ครึ่งวงกลมฝั่งโดนแดด + ขอบเงาเป็นครึ่งวงรีกว้าง |1 − 2·สว่าง| × รัศมี
// ข้างขึ้นสว่างขวา ข้างแรมสว่างซ้าย เอียง 30° แบบเสี้ยวรูปเรือที่เห็นในไทย  ขนาดตามระยะห่างจริง (ใกล้ = ใหญ่)
function updateMoon(now) {
  const path = document.getElementById('moon-lit-d');
  if (!path) return;
  const m = moonPhase(now), R = 21, cx = 40, top = 40 - R, bot = 40 + R;
  const rx = Math.max(0.01, Math.abs(1 - 2 * m.lit) * R).toFixed(2);
  const side = m.waxing ? 1 : 0, gibbous = m.lit > 0.5;
  setAttr(path, 'd', `M${cx} ${top}A${R} ${R} 0 0 ${side} ${cx} ${bot}A${rx} ${R} 0 0 ${gibbous ? side : 1 - side} ${cx} ${top}Z`);
  setAttr(document.getElementById('moon-tilt'), 'transform', `rotate(${m.waxing ? 30 : -30} 40 40)`);
  const halo = document.getElementById('moon-halo'), op = (0.35 + 0.65 * m.lit).toFixed(2);
  if (halo && halo.style.opacity !== op) halo.style.opacity = op;
  const moonEl = document.querySelector('.sky .moon'), sc = (MOON_MEAN_KM / m.dist).toFixed(3);
  if (moonEl && moonEl.style.scale !== sc) moonEl.style.scale = sc;
}
// ระบบสุริยะหน้ารายการ: มองจากด้านบน หมุนกรอบให้โลกอยู่กลางมุมที่เห็น (135°) ดาวดวงอื่นอยู่ตามมุมจริงเทียบกับโลก
// (ดาวที่อยู่อีกฝั่งของดวงอาทิตย์จะเลยขอบจอไป เห็นครบทุกดวงในการ์ด "ท้องฟ้าคืนนี้")
const ORBIT_R = { mercury: 40, venus: 62, earth: 88, mars: 118, jupiter: 162, saturn: 210 };
function updatePlanets(hel) {
  for (const k of Object.keys(ORBIT_R)) {
    const g = document.getElementById('pl-' + k);
    if (!g) continue;
    const th = (135 - (hel[k].lon - hel.earth.lon)) * RAD;
    setAttr(g, 'transform', `translate(${(240 + ORBIT_R[k] * Math.cos(th)).toFixed(1)} ${(ORBIT_R[k] * Math.sin(th)).toFixed(1)})`);
  }
}
// แสงขอบฟ้าตอนพระอาทิตย์ตก/ขึ้น: เข้มสุดตอนพระอาทิตย์ตกพอดี จางหายใน ~70 นาที
function updateDusk(now, sun) {
  const el = document.querySelector('.sky-dusk');
  if (!el) return;
  const mins = Math.min(Math.abs(now - sun.set), Math.abs(now - sun.rise)) / 60000;
  const op = Math.max(0, 1 - mins / 70).toFixed(2);
  if (el.style.opacity !== op) el.style.opacity = op;
  const disp = op > 0 ? '' : 'none';   // นอกช่วงพระอาทิตย์ขึ้น/ตก ไม่ต้องมีเลเยอร์นี้เลย
  if (el.style.display !== disp) el.style.display = disp;
}
function updateSky(now, view) {
  const t = skyTonight(now);
  updateDusk(now, t.sun);
  if (view === 'home') {
    updateMoon(now);
    const c = document.querySelector('.sky .o-const');
    if (c && c.dataset.c !== t.constellation.th) { c.dataset.c = t.constellation.th; c.innerHTML = constSvg(t.constellation); }
  }
  if (view === 'list') updatePlanets(t.helio);
}

// ---------- ดาวตก ----------
// เส้นแสงพุ่งเฉียงลงซ้ายแล้วจางหาย ใช้แค่ transform/opacity แล้วลบ element ทิ้ง
function meteor() {
  const sky = document.querySelector('.sky-fx');   // ชั้นของดาวตกเอง ไม่ให้พื้นฟ้าต้องวาดใหม่
  if (!sky || document.hidden || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const ang = 12 + Math.random() * 10, dist = 260 + Math.random() * 100, r = ang * RAD;   // เฉียงตื้น ๆ จะได้อยู่ในแถบหัวหน้านาน
  const m = document.createElement('i');
  m.className = 'meteor';
  m.style.left = Math.round(innerWidth * (0.45 + Math.random() * 0.5)) + 'px';
  m.style.top = Math.round(14 + Math.random() * 46) + 'px';   // เกิดตรงหัวหน้าที่ไม่มีการ์ดบัง แล้วพุ่งลงไปหลังการ์ด
  sky.appendChild(m);
  const rot = `rotate(${-ang}deg)`, dx = -Math.cos(r) * dist, dy = Math.sin(r) * dist;
  const a = m.animate([
    { transform: `translate3d(0, 0, 0) ${rot} scaleX(.25)`, opacity: 0 },
    { opacity: 1, offset: 0.15 },
    { opacity: 0.9, offset: 0.65 },
    { transform: `translate3d(${dx}px, ${dy}px, 0) ${rot} scaleX(1)`, opacity: 0 }
  ], { duration: 1100, easing: 'cubic-bezier(.2, .6, .35, 1)' });
  a.onfinish = a.oncancel = () => m.remove();
}
// คืนฝนดาวตก (หัวค่ำถึงเช้ามืด) ดาวตกถี่ขึ้น
function showerNow(now) {
  const t = skyTonight(now), hr = now.getHours();
  return !!(t.showers.tonight && (hr >= 18 || hr < 6));
}
const meteorChance = (now) => (showerNow(now) ? 0.75 : 0.3);
function meteorWelcome(now) {
  const n = showerNow(now) ? 3 : 1;
  for (let i = 0; i < n; i++) setTimeout(meteor, 1800 + i * 900);
}
