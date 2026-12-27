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
  const tzH = Math.round(loc.lon / 15);
  const local = new Date(date.getTime() + tzH * 3600000);
  const noon = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 12 - tzH));
  const n = Math.round(daysJ2000(noon) + loc.lon / 360);   // เลขวันของวันนั้น (เที่ยงตามดวงอาทิตย์ที่ลองจิจูดนี้)
  const J = n - loc.lon / 360;
  const M = norm360(357.5291 + 0.98560028 * J);
  const C = 1.9148 * sinD(M) + 0.02 * sinD(2 * M) + 0.0003 * sinD(3 * M);
  const lam = norm360(280.4665 + 0.98564736 * J + C);
  const transit = 2451545.0 + J + 0.0053 * sinD(M) - 0.0069 * sinD(2 * lam);
  const dec = Math.asin(sinD(lam) * sinD(23.4397)) / RAD;
  const cosH = Math.max(-1, Math.min(1, (sinD(-0.833) - sinD(loc.lat) * sinD(dec)) / (cosD(loc.lat) * cosD(dec))));
  const w0 = Math.acos(cosH) / RAD;
  const toDate = (jd) => new Date((jd - 2440587.5) * 86400000);
  return { rise: toDate(transit - w0 / 360), set: toDate(transit + w0 / 360), lam, dec };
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

// ---------- บันทึกโลกจริง (Almanac): สีธรรมชาติประจำวัน, 24 ฤดูย่อยของโลก, น้ำขึ้น–น้ำลงตามแรงดวงจันทร์ ----------
// คำนวณในเครื่องทั้งหมด 100% ไม่ใช้เน็ต (อัปเดต CSS variables วันละ/ชั่วโมงละครั้ง 0 เลเยอร์การ์ดจอเพิ่ม)
const dayOfYear = (d) => Math.round((dayStart(d) - new Date(d.getFullYear(), 0, 0)) / 86400000);

// 1) สีธรรมชาติและประวัติศาสตร์โลก 28 สี (d = โทนสว่างคมใน Dark mode, l = โทนเข้มชัดใน Light mode)
const PIGMENTS = [
  { th: 'ครามไทย', en: 'Indigo', origin: 'ใบครามหมัก · เอเชีย', d: '#6E95EB', l: '#2A4E9E', fact: 'สีย้อมธรรมชาติอายุกว่า 6,000 ปี ต้องหมักใบครามในน้ำแล้วตีให้สัมผัสอากาศถึงจะเปลี่ยนจากสีเขียวเป็นน้ำเงินเข้ม' },
  { th: 'ศิลาดล', en: 'Celadon', origin: 'ขี้เถ้าไม้และแร่เหล็ก · สุโขทัย–ล้านนา', d: '#6CC0AA', l: '#1E7A66', fact: 'สีเขียวหยกนวลจากการเผาเคลือบในเตาอับอากาศ จนแร่เหล็กเปลี่ยนรูปเป็นสีเขียวใสคล้ายหยกธรรมชาติ' },
  { th: 'ลาพิสลาซูลี', en: 'Ultramarine', origin: 'หินแร่ลาพิส · อัฟกานิสถาน', d: '#788EF6', l: '#2E44B8', fact: 'ในยุคเรอเนซองส์เคยมีราคาแพงกว่าทองคำ ศิลปินสงวนไว้ระบายเฉพาะผ้าคลุมบุคคลสำคัญในภาพเขียนเท่านั้น' },
  { th: 'ดินแดง', en: 'Red Ochre', origin: 'ดินเหล็กออกไซด์ · ถ้ำโบราณ', d: '#E59556', l: '#B0531A', fact: 'เม็ดสีแรกของมนุษยชาติ ใช้เขียนภาพผนังถ้ำตั้งแต่ยุคก่อนประวัติศาสตร์กว่า 40,000 ปีก่อน และไม่ซีดจางตามกาลเวลา' },
  { th: 'มาลาไคต์', en: 'Malachite', origin: 'แร่ทองแดงคาร์บอเนต · ธรรมชาติ', d: '#4AC498', l: '#157A57', fact: 'แร่สีเขียวมรกตที่มีลายวงคลื่นตามธรรมชาติ ชาวอียิปต์โบราณนำมาบดละเอียดทำสีเขียนรอบดวงตากันแสงแดด' },
  { th: 'อำพัน', en: 'Amber', origin: 'ยางไม้ดึกดำบรรพ์ · ทะเลบอลติก', d: '#EBB852', l: '#A36B0C', fact: 'ยางไม้โบราณที่แข็งตัวเป็นอัญมณีตลอดหลายสิบล้านปี บางก้อนเก็บรักษาร่างแมลงยุคไดโนเสาร์ไว้ได้อย่างสมบูรณ์' },
  { th: 'ชาดหิน', en: 'Vermilion', origin: 'แร่ซินนาบาร์ · เอเชียตะวันออก', d: '#EE7B6A', l: '#B83424', fact: 'สีแดงสดจากแร่ซินนาบาร์ที่คนโบราณใช้ทำหมึกประทับตราจักรพรรดิและงานลงรักปิดทองในวัดไทยมานับพันปี' },
  { th: 'ม่วงหอยสังข์', en: 'Tyrian Purple', origin: 'หอยทะเลมูเร็กซ์ · เมดิเตอร์เรเนียน', d: '#B488F0', l: '#6C3BA8', fact: 'สีย้อมหายากที่สุดในยุคโรมัน ต้องสกัดจากหอยทะเลนับหมื่นตัวเพื่อให้ได้ผงสีเพียงไม่กี่กรัม จึงเป็นสีเฉพาะราชสำนัก' },
  { th: 'เทอร์ควอยซ์', en: 'Turquoise', origin: 'แร่ทองแดงและฟอสเฟต · เปอร์เซีย', d: '#56C4D4', l: '#147A8C', fact: 'อัญมณีสีฟ้าอมเขียวที่ชื่อแปลว่า “หินตุรกี” เพราะพ่อค้าชาวตะวันตกนำเข้ามาผ่านเส้นทางสายไหมจากเปอร์เซีย' },
  { th: 'ขมิ้นชัน', en: 'Saffron Ochre', origin: 'เหง้าขมิ้น · เอเชียใต้–ไทย', d: '#ECC258', l: '#A8740B', fact: 'สารเคอร์คูมินในเหง้าขมิ้นให้สีเหลืองทองจัดจ้าน ใช้ย้อมจีวรและผ้าพื้นเมืองควบคู่กับสรรพคุณต้านเชื้อแบคทีเรีย' },
  { th: 'ครั่งแดง', en: 'Lac Crimson', origin: 'ยางครั่งธรรมชาติ · ภาคเหนือไทย', d: '#E8768C', l: '#A82644', fact: 'สีแดงทับทิมจากรังของแมลงครั่งบนกิ่งจามจุรี เป็นสีย้อมผ้าไหมไทยโบราณที่ให้เฉดสีเข้มลึกและเงางาม' },
  { th: 'เขียวดิน', en: 'Terre Verte', origin: 'ดินแร่เซลาโดไนต์ · เวโรนา อิตาลี', d: '#7AB88A', l: '#356E45', fact: 'สีเขียวหม่นเย็นตาที่จิตรกรยุคกลางใช้รองพื้นผิวคนก่อนลงสีเนื้อ ทำให้เงาบนใบหน้าในภาพเขียนดูมีชีวิต' },
  { th: 'แก่นฝาง', en: 'Sappanwood', origin: 'แก่นไม้ฝาง · ป่าเบญจพรรณไทย', d: '#E67D6C', l: '#A63A2B', fact: 'น้ำต้มแก่นฝางเปลี่ยนสีได้ตามกรด–ด่าง: ใส่มะนาวจะได้สีส้มทอง ใส่ปูนขาวจะได้สีแดงเข้มเหมือนทับทิม' },
  { th: 'อซูไรต์', en: 'Azurite', origin: 'แร่ทองแดงสีน้ำเงิน · เหมืองโบราณ', d: '#64A2F0', l: '#235DA8', fact: 'แร่สีน้ำเงินลึกที่มักเกิดคู่กับมาลาไคต์ เมื่อสัมผัสความชื้นเป็นเวลานานจะค่อย ๆ แปรสภาพเปลี่ยนเป็นสีเขียวได้เอง' },
  { th: 'หรดาลทอง', en: 'Orpiment Gold', origin: 'แร่ซัลไฟด์สีทอง · งานจิตรกรรมไทย', d: '#F0C45C', l: '#9E6E08', fact: 'แร่สีเหลืองแวววาวคล้ายทองคำ ช่างโบราณใช้เขียนลายรดน้ำและสมุดข่อยเพื่อให้เส้นสีทองเปล่งประกายแม้ในแสงเทียน' },
  { th: 'น้ำเงินปรัสเซีย', en: 'Prussian Blue', origin: 'สีสังเคราะห์ยุคแรก · เบอร์ลิน 1706', d: '#6498E0', l: '#1E4C8A', fact: 'เกิดขึ้นโดยบังเอิญในห้องทดลองเยอรมนี และกลายเป็นสีหลักในภาพพิมพ์คลื่นยักษ์ “The Great Wave” ของโฮคุไซ' },
  { th: 'ทองแดงสนิมเขียว', en: 'Verdigris', origin: 'ออกไซด์ทองแดง · สถาปัตยกรรม', d: '#52C4AD', l: '#177A68', fact: 'ชั้นคราบสีเขียวอมฟ้าที่ปกป้องเนื้อทองแดงไม่ให้ผุกร่อน — คือสาเหตุที่เทพีเสรีภาพเปลี่ยนจากสีน้ำตาลเป็นสีเขียวใน 20 ปี' },
  { th: 'แก่นขนุน', en: 'Jackfruit Ochre', origin: 'แก่นไม้ขนุน · ภูมิปัญญาไทย', d: '#E0A854', l: '#996012', fact: 'แก่นไม้ขนุนแก่เมื่อนำมาต้มจะได้สีเหลืองแกมน้ำตาลอบอุ่น ทนแดดทนฝน จึงเป็นสีย้อมจีวรพระป่าที่สืบทอดมานับร้อยปี' },
  { th: 'รากยอแดง', en: 'Madder Rose', origin: 'รากต้นยอป่า · เส้นทางสายไหม', d: '#E48496', l: '#9E334B', fact: 'สีย้อมแดงกุหลาบที่พบได้ตั้งแต่ผ้าห่อมัมมี่ในอียิปต์ไปจนถึงผ้าทอมืออีสาน ต้องใช้รากไม้ที่โตอย่างน้อย 3 ปี' },
  { th: 'โกเมน', en: 'Garnet', origin: 'แร่ซิลิเกตสีแดงก่ำ · จันทบุรี', d: '#DF7A8A', l: '#96283E', fact: 'ชื่อมาจากคำละตินที่แปลว่า “เมล็ดทับทิม” เป็นหนึ่งในอัญมณีนพเก้าของไทยและช่วยนำทางนักเดินเรือยุคโบราณ' },
  { th: 'หยกเขียว', en: 'Jadeite', origin: 'แร่ไพรอกซีนความดันสูง · เอเชีย', d: '#5DC28C', l: '#1D784B', fact: 'ก่อตัวลึกใต้เปลือกโลกภายใต้แรงดันมหาศาล มีโครงสร้างผลึกประสานแน่นจนเหนียวและทนแรงกระแทกกว่าเหล็กกล้า' },
  { th: 'เปลือกมังคุด', en: 'Mangosteen Tannin', origin: 'เปลือกมังคุด · ภาคใต้–ตะวันออกไทย', d: '#C48A78', l: '#7D4234', fact: 'สารแทนนินเข้มข้นในเปลือกมังคุดให้สีน้ำตาลอมม่วงละมุนตา และช่วยยึดสีธรรมชาติอื่นให้ติดเส้นใยผ้าได้นานขึ้น' },
  { th: 'น้ำเงินโคบอลต์', en: 'Cobalt Blue', origin: 'แร่โคบอลต์เผาอุณหภูมิสูง · เซรามิก', d: '#6E9DF5', l: '#2452AD', fact: 'เม็ดสีที่ทนความร้อนในเตาเผาเซรามิกเกิน 1,200°C ได้โดยไม่เปลี่ยนสี จึงเป็นหัวใจของลายครามและเครื่องถ้วยเบญจรงค์' },
  { th: 'อเมทิสต์', en: 'Amethyst', origin: 'ผลึกควอตซ์ผสมเหล็ก · ภูเขาไฟ', d: '#B48CF2', l: '#6B3CA8', fact: 'เกิดจากผลึกควอตซ์ใสที่มีร่องรอยแร่เหล็กและได้รับรังสีธรรมชาติใต้ดินตลอดล้านปี จนเปล่งสีม่วงโปร่งแสง' },
  { th: 'เขียวมอสป่า', en: 'Forest Moss', origin: 'พืชไบรโอไฟต์ · ป่าดิบชื้น', d: '#7EC27E', l: '#317034', fact: 'มอสไม่มีรากจริงแต่ดูดซับน้ำฝนได้มากกว่าน้ำหนักตัวถึง 20 เท่า ช่วยเก็บความชุ่มชื้นให้ผืนป่าเหมือนฟองน้ำธรรมชาติ' },
  { th: 'ทรายปะการัง', en: 'Coral Sand', origin: 'เปลือกหอยและหินปูน · ทะเลอันดามัน', d: '#E5AE88', l: '#9C5C36', fact: 'หาดทรายสีขาวอมชมพูตามเกาะเขตร้อนส่วนใหญ่เกิดจากปลานกแก้วที่แทะสาหร่ายบนปะการังแล้วถ่ายออกมาเป็นเม็ดทรายละเอียด' },
  { th: 'สีหมึกถ่านไม้', en: 'Sumi Carbon', origin: 'เขม่าไม้สน · เครื่องเขียนเอเชีย', d: '#98A8C8', l: '#3A4763', fact: 'ทำจากเขม่าการเผาไม้สนผสมกาวธรรมชาติ เมื่อฝนกับน้ำในแท่นหินจะแตกตัวเป็นเฉดเทา–ดำได้นับร้อยระดับ' },
  { th: 'เปลือกหอยมุก', en: 'Nacre', origin: 'แคลเซียมคาร์บอเนตซ้อนชั้น · ทะเลลึก', d: '#86B8DC', l: '#2C608A', fact: 'ความเหลือบสีรุ้งของมุกไม่ได้เกิดจากเม็ดสี แต่เกิดจากชั้นผลึกบางระดับนาโนเมตรที่หักเหแสงเหมือนปริซึมจิ๋ว' }
];
function pigmentOf(date) {
  const idx = (date.getFullYear() * 7 + dayOfYear(date)) % PIGMENTS.length;
  return PIGMENTS[idx];
}

// 2) 24 ฤดูย่อยของโลก (Solar Terms: คำนวณตรงจากลองจิจูดดวงอาทิตย์ 0°–360° ทุก 15° ใน sunTimes)
const SOLAR_TERMS = [
  { th: 'วสันตวิษุวัต', en: 'Vernal Equinox', deg: 0, note: 'ดวงอาทิตย์ตั้งฉากเส้นศูนย์สูตรพอดี กลางวันกับกลางคืนยาวเท่ากันทั่วโลก ลมเริ่มเปลี่ยนสู่ฤดูร้อนของไทย' },
  { th: 'ชิงหมิง · ฟ้าโปร่ง', en: 'Pure Brightness', deg: 15, note: 'อากาศร้อนและท้องฟ้าใส ดอกราชพฤกษ์และหางนกยูงเริ่มผลิดอกสีทอง–ส้มตามถนนทั่วไทย' },
  { th: 'กู๋อวี่ · ฝนโปรยต้นฤดู', en: 'Grain Rain', deg: 30, note: 'ดวงอาทิตย์โคจรผ่านตั้งฉากเหนือกรุงเทพฯ ช่วงปลาย เม.ย. เงาตอนเที่ยงตรงจะหดสั้นจนแทบอยู่ใต้เท้า' },
  { th: 'ลี่เซี่ย · เริ่มฤดูร้อนซีกโลกเหนือ', en: 'Start of Summer', deg: 45, note: 'ลมมรสุมตะวันตกเฉียงใต้เริ่มก่อตัวเหนือทะเลอันดามัน พาความชื้นและฝนแรกเข้าสู่ผืนป่าไทย' },
  { th: 'เสี่ยวหม่าน · น้ำเริ่มหลาก', en: 'Grain Buds', deg: 60, note: 'เข้าสู่ฤดูฝนเต็มตัวในไทย แม่น้ำลำธารเริ่มมีน้ำไหลหลาก ผืนนาเริ่มเตรียมหว่านข้าว' },
  { th: 'หมางจ้ง · ฤดูเพาะปลูก', en: 'Grain in Ear', deg: 75, note: 'กลางวันยาวขึ้นทุกวัน แสงแดดช่วงเช้ารุนแรงแต่มีฝนช่วยคลายร้อนช่วงบ่ายแก่ ๆ' },
  { th: 'ครีษมายัน · กลางวันยาวสุด', en: 'Summer Solstice', deg: 90, note: 'แกนโลกเอียงขั้วเหนือเข้าหาดวงอาทิตย์มากที่สุด ประเทศไทยมีช่วงกลางวันยาวเกือบ 13 ชั่วโมงเต็ม' },
  { th: 'เสี่ยวสู่ · กลางฤดูฝน', en: 'Minor Heat', deg: 105, note: 'พื้นที่ชุ่มน้ำและบึงบัวในไทยสมบูรณ์ที่สุด ดอกบัวหลวงบานรับแสงเช้าและหิ่งห้อยชุกชุมยามค่ำ' },
  { th: 'ต้าสู่ · ไอร้อนชื้น', en: 'Major Heat', deg: 120, note: 'ความชื้นในอากาศสูงและร่องมรสุมพาดผ่านตอนบนของไทย กลางวันเริ่มค่อย ๆ สั้นลงวันละไม่กี่สิบวินาที' },
  { th: 'ลี่ชิว · ปลายร้อนซีกโลกเหนือ', en: 'Start of Autumn', deg: 135, note: 'ทุ่งนาภาคกลางเขียวขจีเต็มพื้นที่ ลมมรสุมยังคงพัดฝนเข้ามาชุกช่วงเย็นถึงค่ำ' },
  { th: 'ฉู่สู่ · ฝนชุกปลายฤดู', en: 'End of Heat', deg: 150, note: 'ดวงอาทิตย์เคลื่อนผ่านตั้งฉากเหนือกรุงเทพฯ อีกรอบในช่วงกลาง ส.ค. ก่อนลดมุมลงทางใต้' },
  { th: 'ไป๋ลู่ · น้ำค้างแรก', en: 'White Dew', deg: 165, note: 'ร่องฝนเลื่อนลงมาพาดผ่านภาคกลางและภาคตะวันออก ตอนเช้ามืดเริ่มสัมผัสไอน้ำเย็นได้บนยอดดอย' },
  { th: 'ศารทวิษุวัต', en: 'Autumnal Equinox', deg: 180, note: 'ดวงอาทิตย์ข้ามเส้นศูนย์สูตรลงซีกโลกใต้ กลางวันและกลางคืนกลับมาเท่ากัน 12 ชั่วโมงอีกครั้ง' },
  { th: 'หานลู่ · ปลายฝนต้นหนาว', en: 'Cold Dew', deg: 195, note: 'มวลอากาศเย็นจากตอนเหนือเริ่มแผ่ลงมา ลมเปลี่ยนทิศและฝนในภาคเหนือ–อีสานเริ่มซาลง' },
  { th: 'ซวงเจี้ยง · หมอกยามเช้า', en: 'Frost’s Descent', deg: 210, note: 'ท้องฟ้าหลังฝนใสสะอาด เหมาะชมทะเลหมอกบนภูเขาสูง และเป็นช่วงเริ่มเก็บเกี่ยวข้าวนาปี' },
  { th: 'ลี่ตง · ต้นฤดูหนาว', en: 'Start of Winter', deg: 225, note: 'ลมมรสุมตะวันออกเฉียงเหนือพัดสม่ำเสมอ อากาศตอนเช้าเย็นสบาย นกอพยพเริ่มบินมาถึงชายฝั่งไทย' },
  { th: 'เสี่ยวเสวี่ย · ลมหนาวแรก', en: 'Minor Snow', deg: 240, note: 'ช่วงค่ำมาถึงเร็วขึ้นชัดเจน ท้องฟ้าแห้งและปลอดโปร่ง ทำให้เห็นดวงดาวและทางช้างเผือกชัดกว่าฤดูฝน' },
  { th: 'ต้าเสวี่ย · ลมหนาวพัดแรง', en: 'Major Snow', deg: 255, note: 'อากาศเย็นลงทั่วไทยตอนบน ตอนกลางคืนยาวกว่ากลางวันเกือบ 1 ชั่วโมงครึ่ง เหมาะดูฝนดาวตกเจมินิดส์' },
  { th: 'เหมายัน · กลางคืนยาวสุด', en: 'Winter Solstice', deg: 270, note: 'แกนโลกเอียงขั้วเหนือออกจากดวงอาทิตย์มากที่สุด ประเทศไทยมีกลางคืนยาวที่สุดในรอบปี (~12 ชม. 42 น.)' },
  { th: 'เสี่ยวหาน · หนาวจัดต้นปี', en: 'Minor Cold', deg: 285, note: 'แม้กลางวันเริ่มยาวขึ้นทีละน้อยแล้ว แต่มวลอากาศเย็นสะสมทำให้ยอดดอยภาคเหนือมักเกิดน้ำค้างแข็ง (เหมยขาบ)' },
  { th: 'ต้าหาน · ปลายลมหนาว', en: 'Major Cold', deg: 300, note: 'ช่วงลมหนาวระลอกสุดท้าย ดอกนางพญาเสือโคร่งบนดอยสูงบานสะพรั่งเป็นสีชมพูก่อนลมเปลี่ยนทิศ' },
  { th: 'ลี่ชุน · แดดเริ่มอุ่น', en: 'Start of Spring', deg: 315, note: 'ความชื้นจากอ่าวไทยเริ่มพัดกลับขึ้นมา ดอกชมพูพันธุ์ทิพย์และกัลปพฤกษ์เริ่มผลิบานรับแสงอุ่น' },
  { th: 'อวี่สุ่ย · ลมว่าวพัดขึ้น', en: 'Rain Water', deg: 330, note: 'ลมใต้หรือ “ลมว่าว” เริ่มพัดสม่ำเสมอช่วงบ่าย เป็นสัญญาณเปลี่ยนผ่านจากฤดูหนาวเข้าสู่ฤดูร้อนของไทย' },
  { th: 'จิงเจ๋อ · ชีวิตตื่นรับแดด', en: 'Awakening of Insects', deg: 345, note: 'กลางวันยาวเกือบเท่ากลางคืนแล้ว ไม้ผลเขตร้อนอย่างมะม่วงและลิ้นจี่เริ่มติดผลทั่วสวน' }
];
function solarTermOf(now, sun) {
  const lon = norm360(sun.lam);
  const idx = Math.floor(lon / 15) % 24;
  const dlMins = Math.round((sun.set - sun.rise) / 60000);
  const dlH = Math.floor(dlMins / 60), dlM = dlMins % 60;
  return { ...SOLAR_TERMS[idx], lon: Math.round(lon), dec: sun.dec.toFixed(1), dlText: `${dlH} ชม. ${dlM} น.` };
}
// อุณหภูมิสีและทิศแสงแดดจริง ณ เวลานั้นในกรุงเทพฯ (คำนวณจากเวลาขึ้น–ตกจริงของวันนั้น)
function solarLight(now, sun) {
  const t = now.getTime(), r = sun.rise.getTime(), s = sun.set.getTime();
  if (t >= r - 25 * 60000 && t < r + 170 * 60000) return { label: 'แสงเช้า · 2900K', x: '84%', d: 'rgba(255, 202, 118, .15)', l: 'rgba(244, 176, 68, .14)' };
  if (t >= r + 170 * 60000 && t < s - 140 * 60000) return { label: 'แสงกลางวัน · 5400K', x: '50%', d: 'rgba(196, 222, 255, .11)', l: 'rgba(128, 166, 238, .12)' };
  if (t >= s - 140 * 60000 && t <= s + 35 * 60000) return { label: 'แสงเย็น · 2400K', x: '16%', d: 'rgba(255, 146, 88, .16)', l: 'rgba(235, 116, 66, .14)' };
  return { label: 'แสงจันทร์ยามค่ำ', x: '50%', d: 'rgba(130, 152, 240, .12)', l: 'rgba(116, 134, 210, .10)' };
}

// 3) น้ำขึ้น–น้ำลงตามแรงดึงดูดดวงจันทร์–ดวงอาทิตย์ (Harmonic M2 12.42 ชม. + S2 12.0 ชม. + น้ำเกิด/น้ำตาย)
const OCEAN_FACTS = [
  'ช่วงน้ำเกิด แรงดึงของดวงจันทร์และดวงอาทิตย์เรียงแนวเดียวกัน ทำให้น้ำขึ้นสูงและลงต่ำกว่าปกติ',
  'ช่วงน้ำตาย ดวงจันทร์ทำมุมฉากกับดวงอาทิตย์ แรงดึงหักล้างกันบางส่วน น้ำทะเลจึงนิ่งและใสขึ้น',
  'แพลงก์ตอนเรืองแสงในอ่าวไทยจะเปล่งแสงสีฟ้าทันทีที่คลื่นซัด เพื่อป้องกันตัวจากผู้ล่าในยามค่ำ',
  'ป่าชายเลนช่วยกรองเกลือออกจากน้ำทะเลได้กว่า 90% ผ่านเยื่อหุ้มรากที่ละเอียดระดับโมเลกุล',
  'ปลาหมึกกระดองเปลี่ยนสีและลวดลายผิวได้ในเสี้ยววินาที แม้ดวงตาของมันจะมองเห็นโลกเป็นภาพขาวดำ',
  'หญ้าทะเลในอ่าวไทยและอันดามันดูดซับก๊าซคาร์บอนไดออกไซด์ลงใต้พื้นทะเลได้เร็วกว่าป่าบกหลายเท่า',
  'พะยูนในทะเลตรังกินหญ้าทะเลได้มากถึงวันละ 30 กิโลกรัม และต้องขึ้นมาหายใจที่ผิวน้ำทุกไม่กี่นาที',
  'ปะการังจำนวนมากในทะเลเขตร้อนจะปล่อยไข่พร้อมกันทั้งแนวในคืนหลังพระจันทร์เต็มดวงเพื่อเพิ่มโอกาสรอด',
  'เสียงร้องของวาฬสีน้ำเงินเดินทางใต้น้ำได้ไกลเกิน 1,000 กิโลเมตร เพราะน้ำนำคลื่นเสียงได้เร็วกว่าอากาศกว่า 4 เท่า',
  'ร่องลึกมาเรียนาลึกเกือบ 11 กิโลเมตร แรงดันน้ำที่ก้นร่องลึกสูงกว่าผิวน้ำทะเลมากกว่า 1,000 เท่า',
  'กระแสน้ำมหาสมุทรทำหน้าที่เหมือนสายพานยักษ์ ช่วยกระจายความร้อนจากเส้นศูนย์สูตรไปยังขั้วโลก',
  'เต่าทะเลจำสนามแม่เหล็กโลกของชายหาดที่ตัวเองฟักออกจากไข่ได้ และว่ายกลับมาวางไข่ที่เดิมหลังผ่านไป 20 ปี',
  'น้ำทะเลเค็มเพราะฝนชะล้างแร่ธาตุจากหินบนบกไหลลงแม่น้ำสะสมในมหาสมุทรต่อเนื่องนับพันล้านปี',
  'ปลากระเบนราหูและฉลามวาฬเป็นยักษ์ใจดีแห่งท้องทะเล กินเพียงแพลงก์ตอนและสัตว์น้ำขนาดจิ๋วเป็นอาหาร',
  'แสงสีแดงถูกน้ำทะเลดูดกลืนหายไปตั้งแต่ความลึก 10 เมตร สัตว์ทะเลลึกจึงมักมีตัวสีแดงเพื่อพรางตัวให้กลืนกับความมืด',
  'แมงกะพรุนไม่มีทั้งสมองและหัวใจ แต่ดำรงเผ่าพันธุ์อยู่ในมหาสมุทรมาแล้วนานกว่า 500 ล้านปี',
  'แรงดึงดูดของน้ำขึ้น–น้ำลงค่อย ๆ ชะลอการหมุนของโลก ทำให้ 1 วันบนโลกยาวขึ้นราว 2 มิลลิวินาทีในทุกศตวรรษ',
  'ม้าน้ำเป็นสัตว์ทะเลชนิดเดียวที่ตัวผู้ตั้งท้องและฟักลูกอ่อนในถุงหน้าท้องจนพร้อมว่ายน้ำเองได้',
  'ภูเขาไฟใต้น้ำและปล่องน้ำพุร้อนใต้ทะเลลึกสร้างระบบนิเวศที่ไม่ต้องพึ่งแสงอาทิตย์เลยแม้แต่นิดเดียว',
  'ออกซิเจนมากกว่าครึ่งหนึ่งที่เราหายใจอยู่ทุกวันนี้ ไม่ได้มาจากป่าไม้ แต่ผลิตโดยแพลงก์ตอนพืชในมหาสมุทร'
];
function tideInfo(now) {
  const m = moonPhase(now);
  // สัดส่วนน้ำเกิด/น้ำตาย: 1 = วันเพ็ญ/เดือนมืด (น้ำเกิด), 0 = ครึ่งดวง (น้ำตาย)
  const spring = Math.abs(cosD(m.elong));
  const king = spring > 0.85 && m.dist < SUPERMOON_KM + 4000;
  const kind = king ? 'น้ำเกิดแรงพิเศษ' : spring > 0.58 ? 'น้ำเกิด' : spring < 0.34 ? 'น้ำตาย' : 'น้ำปานกลาง';
  // คำนวณระดับน้ำสัมพัทธ์ ณ ชั่วโมง h ของวันนี้ตามเวลาไทย (UTC+7): ซิงก์เฟส S2 กับมุมห่างดวงจันทร์ (2·elong) ให้น้ำเกิดสูงกว่าน้ำตายเสมอ
  const bkk = new Date(now.getTime() + 7 * 3600000);
  const baseDay = Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), bkk.getUTCDate()) - 7 * 3600000;
  const hrNow = bkk.getUTCHours() + bkk.getUTCMinutes() / 60 + bkk.getUTCSeconds() / 3600;
  const amp = Math.hypot(0.72 + 0.28 * cosD(2 * m.elong), 0.28 * sinD(2 * m.elong));
  const levelAt = (h) => {
    const d = (baseDay + h * 3600000) / 86400000 - 10957.5;
    const pM2 = ((d * 24) / 12.4206012) * Math.PI * 2 + 1.1;
    const pS2 = pM2 + 2 * m.elong * RAD + ((h - hrNow) * (1 / 12 - 1 / 12.4206012)) * Math.PI * 2;
    return 0.72 * Math.sin(pM2) + 0.28 * Math.sin(pS2);
  };
  const cur = levelAt(hrNow), next = levelAt(hrNow + 0.35);
  const rising = next >= cur;
  const state = cur > 0.68 * amp ? 'ใกล้ช่วงน้ำขึ้นสูงสุด' : cur < -0.68 * amp ? 'ใกล้ช่วงน้ำลงต่ำสุด' : (rising ? 'น้ำกำลังขึ้น' : 'น้ำกำลังลง');
  const pts = [];
  for (let h = 0; h <= 24; h += 1) pts.push([h, levelAt(h)]);
  const bkkDoy = Math.round((Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), bkk.getUTCDate()) - Date.UTC(bkk.getUTCFullYear(), 0, 0)) / 86400000);
  const fact = OCEAN_FACTS[(bkk.getUTCFullYear() * 5 + bkkDoy) % OCEAN_FACTS.length];
  return { kind, state, rising, hrNow, cur, pts, fact };
}
function tideSvg(tide) {
  const W = 180, H = 34, mid = 17, sy = 11.5;
  const toX = (h) => (h / 24) * W, toY = (v) => mid - v * sy;
  const path = tide.pts.map(([h, v], i) => `${i ? 'L' : 'M'}${toX(h).toFixed(1)} ${toY(v).toFixed(1)}`).join(' ');
  const fill = `${path} L${W} ${H} L0 ${H} Z`;
  const dx = toX(tide.hrNow).toFixed(1), dy = toY(tide.cur).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" class="tide-svg" aria-hidden="true">`
    + `<line x1="0" y1="${mid}" x2="${W}" y2="${mid}" class="tide-mid"/>`
    + `<path d="${fill}" class="tide-fill"/>`
    + `<path d="${path}" class="tide-line"/>`
    + `<circle cx="${dx}" cy="${dy}" r="3.4" class="tide-dot"/>`
    + `</svg>`;
}

// อัปเดต CSS variables ของสีธรรมชาติประจำวัน + แสงแดดจริง + ระดับน้ำทะเลในบาร์ (เขียนเฉพาะตอนค่าเปลี่ยน = 0 repaint ระหว่างเลื่อน)
let almanacKey = '';
function updateAlmanacTheme(now, sun) {
  const key = String(Math.floor(now.getTime() / 900000));
  if (almanacKey === key) return;
  almanacKey = key;
  const root = document.documentElement.style;
  const pig = pigmentOf(now);
  const sl = solarLight(now, sun);
  const tide = tideInfo(now);
  // แปลงระดับน้ำ (-1 ต่ำสุด → +1 สูงสุด) เป็นตำแหน่งคลื่นในบาร์ (56% น้ำลงต่ำ → 20% น้ำขึ้นสูง พอดีขอบล่างตัวอักษรไม่ทับกลางคำ)
  const tidePct = Math.round(38 - tide.cur * 18);
  root.setProperty('--pig-d', pig.d);
  root.setProperty('--pig-l', pig.l);
  root.setProperty('--sun-x', sl.x);
  root.setProperty('--sun-glow-d', sl.d);
  root.setProperty('--sun-glow-l', sl.l);
  root.setProperty('--tide-off', tidePct + '%');
}

// ---------- สรุป "ท้องฟ้าคืนนี้" (จำไว้ทั้งวัน คำนวณใหม่เมื่อข้ามวัน) ----------
let tonightMemo = null;
function skyTonight(now) {
  const bkkDay = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const key = now.toDateString() + ':' + bkkDay + ':' + (now.getHours() < 6 ? now.getHours() : 'eve');
  if (tonightMemo && tonightMemo.key === key) return tonightMemo.v;
  // "คืนนี้" = 3 ทุ่ม ถ้าเลยเที่ยงคืนแล้วแต่ยังไม่เช้า ใช้เวลาตอนนี้
  const ref = now.getHours() < 6 ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21);
  const m = moonPhase(ref);
  const toFull = norm360(180 - m.elong) / 12.19, toNew = norm360(360 - m.elong) / 12.19;
  const fulls = nextFullMoons(now, 14);
  const nextSuper = fulls.find((f) => f.dist < SUPERMOON_KM);
  const sun = sunTimes(now);
  const v = {
    moon: m,
    moonCount: m.waxing ? { full: true, days: Math.round(toFull) } : { full: false, days: Math.round(toNew) },
    superTonight: m.lit >= 0.97 && m.dist < SUPERMOON_KM,
    bigger: Math.round((MOON_MEAN_KM / m.dist - 1) * 100),
    nextSuper,
    sun,
    planets: planetsSeen(ref),
    helio: helio(ref),
    showers: showerInfo(now),
    constellation: constellationOf(now),
    pigment: pigmentOf(now),
    solarTerm: solarTermOf(now, sun)
  };
  tonightMemo = { key, v };
  return v;
}

// ---------- วาดของบนท้องฟ้าให้ตรงกับคืนนี้ (แตะ DOM เฉพาะตอนค่าเปลี่ยน) ----------
const setAttr = (el, k, v) => { if (el && el.getAttribute(k) !== v) el.setAttribute(k, v); };
// ดวงจันทร์: ครึ่งวงกลมฝั่งโดนแดด + ขอบเงาเป็นครึ่งวงรีกว้าง |1 − 2·สว่าง| × รัศมี
// ข้างขึ้นสว่างขวา ข้างแรมสว่างซ้าย เอียง 30° แบบเสี้ยวรูปเรือที่เห็นในไทย  ขนาดตามระยะห่างจริง (ใกล้ = ใหญ่)
let moonMemo = null;
function updateMoon(now) {
  const key = Math.floor(now.getTime() / 600000);   // เฟสดวงจันทร์เปลี่ยนช้ามาก จำผลทุก 10 นาที ลด DOM/trig ในรอบ 5 วิ
  if (moonMemo && moonMemo.key === key && moonMemo.el && moonMemo.el.isConnected) return;
  const path = document.getElementById('moon-lit-d');
  if (!path) return;
  moonMemo = { key, el: path };
  const m = moonPhase(now), R = 21, cx = 40, top = 40 - R, bot = 40 + R;
  const rx = Math.max(0.01, Math.abs(1 - 2 * m.lit) * R).toFixed(2);
  const side = m.waxing ? 1 : 0, gibbous = m.lit > 0.5;
  setAttr(path, 'd', `M${cx} ${top}A${R} ${R} 0 0 ${side} ${cx} ${bot}A${rx} ${R} 0 0 ${gibbous ? side : 1 - side} ${cx} ${top}Z`);
  setAttr(document.getElementById('moon-tilt'), 'transform', `rotate(${m.waxing ? 30 : -30} 40 40)`);
  const lit = Math.max(0, Math.min(1, m.lit));
  const setSt = (el, k, v) => { if (el && el.style[k] !== v) el.style[k] = v; };
  // แสงจันทร์จริงเร่งสว่างแบบ opposition surge ใกล้เพ็ญ: ออร่า/วงทรงกลด/แฉกผลึกน้ำแข็งเปิดรับแสงต่างจังหวะกันอย่างเป็นธรรมชาติ
  setSt(document.getElementById('moon-halo'), 'opacity', String(Number((0.18 + 0.82 * Math.pow(lit, 1.15)).toFixed(2))));
  const aura = document.getElementById('moon-aura');
  setSt(aura, 'opacity', String(Number((0.08 + 0.92 * Math.pow(lit, 1.15)).toFixed(2))));
  setSt(aura, 'scale', String(Number((0.76 + 0.28 * Math.pow(lit, 1.1)).toFixed(3))));
  const ring = document.getElementById('moon-halo-ring');
  setSt(ring, 'scale', String(Number((0.84 + 0.18 * Math.pow(lit, 1.25)).toFixed(3))));
  setSt(document.getElementById('moon-ring-arc'), 'opacity', String(Number((0.04 + 0.96 * Math.pow(lit, 1.55)).toFixed(2))));
  setSt(document.getElementById('moon-flares'), 'opacity', String(Number(Math.pow(lit, 2.35).toFixed(2))));
  const tide = document.getElementById('moon-tide-arcs');
  setSt(tide, 'opacity', String(Number((0.22 + 0.78 * Math.pow(lit, 1.15)).toFixed(2))));
  setSt(tide, 'scale', String(Number((0.90 + 0.12 * Math.pow(lit, 1.1)).toFixed(3))));
  const wrap = document.querySelector('.sky .moon-wrap') || document.querySelector('.sky .moon');
  setSt(wrap, 'scale', String(Number((MOON_MEAN_KM / m.dist).toFixed(3))));
}
// ระบบสุริยะหน้ารายการ: มองจากด้านบน หมุนกรอบให้โลกอยู่กลางมุมที่เห็น (135°) ดาวดวงอื่นอยู่ตามมุมจริงเทียบกับโลก
// (ดาวที่อยู่อีกฝั่งของดวงอาทิตย์จะเลยขอบจอไป เห็นครบทุกดวงในการ์ด "ท้องฟ้าคืนนี้")
const ORBIT_R = { mercury: 40, venus: 62, earth: 88, mars: 118, jupiter: 162, saturn: 210 };
let planetsMemo = null;
function updatePlanets(hel) {
  if (planetsMemo && planetsMemo.hel === hel && planetsMemo.el && planetsMemo.el.isConnected) return;
  let firstEl = null;
  for (const k of Object.keys(ORBIT_R)) {
    const g = document.getElementById('pl-' + k);
    if (!g) continue;
    if (!firstEl) firstEl = g;
    const th = (135 - (hel[k].lon - hel.earth.lon)) * RAD;
    setAttr(g, 'transform', `translate(${(240 + ORBIT_R[k] * Math.cos(th)).toFixed(1)} ${(ORBIT_R[k] * Math.sin(th)).toFixed(1)})`);
  }
  if (firstEl) planetsMemo = { hel, el: firstEl };
}
// แสงขอบฟ้าตอนพระอาทิตย์ตก/ขึ้น: เข้มสุดตอนพระอาทิตย์ตกพอดี จางหายใน ~70 นาที
function updateDusk(now, sun) {
  const el = document.querySelector('.sky-dusk');
  if (!el) return;
  const mins = Math.min(Math.abs(now - sun.set), Math.abs(now - sun.rise)) / 60000;
  const opNum = Number(Math.max(0, 1 - mins / 70).toFixed(2)), op = String(opNum);
  if (el.style.opacity !== op) el.style.opacity = op;
  const disp = opNum > 0 ? '' : 'none';   // นอกช่วงพระอาทิตย์ขึ้น/ตก ไม่ต้องมีเลเยอร์นี้เลย
  if (el.style.display !== disp) el.style.display = disp;
}
function updateSky(now, view) {
  const t = skyTonight(now);
  updateAlmanacTheme(now, t.sun);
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
  if (!sky || document.hidden || !document.body.animate || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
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
