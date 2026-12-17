'use strict';
/* TT Money v3 — SVG Icon Registry & Category Rules (Zero Emoji UI) */

const UI_ICONS = {
  chevL: '<path d="m14.5 6-6 6 6 6"/>',
  chevR: '<path d="m9.5 6 6 6-6 6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.8-3.8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3.5v3M16 3.5v3M3.5 9.5h17"/>',
  backspace: '<path d="M20 6H9.2a2 2 0 0 0-1.5.7L3.5 12l4.2 5.3a2 2 0 0 0 1.5.7H20a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 20 6z"/><path d="m15.5 9.5-5 5m0-5 5 5"/>',
  ledger: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4.5"/>',
  leaf: '<path d="M19.5 4.5C13 4.5 6.5 7.5 5 15.5c-.2 1.2.8 2.2 2 2 8-1.5 11.5-7 12.5-13z"/><path d="M5 19.5c2.5-3.5 6-6.5 10.5-9"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  edit: '<path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2"/><path d="M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12"/>'
};

function uiIcon(name, size) {
  const s = size || 18;
  const span = h('span', { class: 'svg-ic', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${UI_ICONS[name]}</svg>`;
  return span;
}

const ICONS = {
  food: { h: 22, d: '<path d="M4 12.5h16a8 8 0 0 1-16 0z"/><path d="M3 12.5h18M9 20.5h6"/><path d="M9.5 8.5c0-1.5 1.2-2.2 1.2-3.5M13.5 8.5c0-1.5 1.2-2.2 1.2-3.5"/>' },
  coffee: { h: 30, d: '<path d="M5 9h11v4.5a5.5 5.5 0 0 1-11 0z"/><path d="M16 10h1.8a2.5 2.5 0 0 1 0 5H16"/><path d="M4.5 19.5h12"/><path d="M8.5 5v1.8M12.5 5v1.8"/>' },
  drink: { h: 15, d: '<path d="M7 8.5h10l-1.2 11a1.5 1.5 0 0 1-1.5 1.3H9.7a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M5.5 8.5h13M12.5 8.5 14 3.5h2.5"/>' },
  car: { h: 210, d: '<path d="M5.5 11 7.3 6.3a1.8 1.8 0 0 1 1.7-1.1h6a1.8 1.8 0 0 1 1.7 1.1L18.5 11"/><rect x="3.5" y="11" width="17" height="6" rx="2"/><path d="M6 17v2.2M18 17v2.2"/><circle cx="7.5" cy="14" r=".9" fill="currentColor" stroke="none"/><circle cx="16.5" cy="14" r=".9" fill="currentColor" stroke="none"/>' },
  home: { h: 265, d: '<path d="M3.5 10.5 12 3.8l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-5.5h-5v5.5H5A1.5 1.5 0 0 1 3.5 19z"/>' },
  bill: { h: 45, d: '<path d="M13 3 5.5 13.5h5.8L10.5 21 18 10.5h-5.8z"/>' },
  phone: { h: 215, d: '<rect x="6.5" y="3" width="11" height="18" rx="2.5"/><path d="M11 17.8h2"/>' },
  sub: { h: 330, d: '<rect x="3.5" y="5" width="17" height="12" rx="2.5"/><path d="m10.5 8.8 4.2 2.2-4.2 2.2z"/><path d="M8.5 20h7"/>' },
  game: { h: 275, d: '<rect x="3" y="7.5" width="18" height="10" rx="4.5"/><path d="M8 10.5v4M6 12.5h4"/><circle cx="15.2" cy="11.3" r=".9" fill="currentColor" stroke="none"/><circle cx="17.2" cy="13.3" r=".9" fill="currentColor" stroke="none"/>' },
  shop: { h: 340, d: '<path d="M5.5 8.5h13l-1 11a1.5 1.5 0 0 1-1.5 1.3H8a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M9 8.5V6.8a3 3 0 0 1 6 0v1.7"/>' },
  study: { h: 195, d: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v15H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 18.5A2 2 0 0 1 6.5 16.5H19"/><path d="M8.5 8h6.5"/>' },
  health: { h: 0, d: '<path d="M12 20s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M12 9.5v4M10 11.5h4"/>' },
  gadget: { h: 185, d: '<path d="M4.5 14.5V12a7.5 7.5 0 0 1 15 0v2.5"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.8"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.8"/>' },
  gift: { h: 350, d: '<rect x="4.5" y="9.5" width="15" height="10.5" rx="1.8"/><path d="M3.5 9.5h17M12 9.5V20"/><path d="M12 9.5c-1.8-3.5-5-3.8-5-1.6S10 9.5 12 9.5c2 0 5 .8 5-1.6s-3.2-1.9-5 1.6z"/>' },
  fun: { h: 300, d: '<path d="M4 8.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 3v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-3z"/><path d="M9.5 6.5v11" stroke-dasharray="2 2.5"/>' },
  pet: { h: 35, d: '<circle cx="6.5" cy="10" r="1.6"/><circle cx="10" cy="6.5" r="1.6"/><circle cx="14" cy="6.5" r="1.6"/><circle cx="17.5" cy="10" r="1.6"/><path d="M12 11.5c-2.8 0-5 3.3-5 5.6 0 1.4 1.3 2.3 2.8 1.9l2.2-.6 2.2.6c1.5.4 2.8-.5 2.8-1.9 0-2.3-2.2-5.6-5-5.6z"/>' },
  salary: { h: 145, d: '<rect x="3" y="6" width="18" height="12" rx="2.2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>' },
  work: { h: 160, d: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.2"/><path d="M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7M3.5 12.2h17"/>' },
  refund: { h: 175, d: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>' },
  transfer: { h: 225, d: '<path d="M4.5 8.5h15l-3.5-3.5M19.5 15.5h-15L8 19"/>' },
  saving: { h: 150, d: '<ellipse cx="12" cy="6.5" rx="6.8" ry="2.5"/><path d="M5.2 6.5v5.2c0 1.4 3 2.5 6.8 2.5s6.8-1.1 6.8-2.5V6.5"/><path d="M5.2 11.7V17c0 1.4 3 2.5 6.8 2.5s6.8-1.1 6.8-2.5v-5.3"/>' },
  bank: { h: 218, d: '<path d="M3.5 9.5 12 4.5l8.5 5"/><path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 19.5h17"/>' },
  shirt: { h: 25, d: '<path d="M8.5 4 4 6.5l1.8 4L8 9.6V20h8V9.6l2.2.9L20 6.5 15.5 4a3.5 3.5 0 0 1-7 0z"/>' },
  beauty: { h: 320, d: '<path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z"/><path d="M17.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>' },
  cart: { h: 120, d: '<path d="M3.5 4.5h2.2l2 10.5h10.2l1.8-7.5H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>' },
  wifi: { h: 200, d: '<path d="M4 9.5a11.5 11.5 0 0 1 16 0M6.8 12.6a7.5 7.5 0 0 1 10.4 0M9.6 15.6a3.5 3.5 0 0 1 4.8 0"/><circle cx="12" cy="18.8" r=".9" fill="currentColor" stroke="none"/>' },
  loan: { h: 30, d: '<circle cx="15" cy="7.5" r="3"/><path d="M3.5 14.5h3l3.2-1.2a2 2 0 0 1 1.6.1l3.2 1.6a1.3 1.3 0 0 1-1 2.4l-3-.8"/><path d="M6.5 14.5V20M6.5 19h5.8a3 3 0 0 0 1.6-.5l5.6-3.8a1.4 1.4 0 0 0-1.6-2.3l-3 1.8"/>' },
  fee: { h: 50, d: '<path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>' },
  more: { h: 220, d: '<circle cx="6.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>' },
  plus: { h: 220, d: '<path d="M12 5.5v13M5.5 12h13"/>' }
};

const CAT_ICON_RULES = [
  [/ชาบู|หมูกระทะ|ปิ้งย่าง|บุฟเฟ่ต์|buffet/i, 'food'],
  [/กาแฟ|coffee|cafe|คาเฟ่|ลาเต้|อเมริกาโน่|starbucks|สตาร์บัค|amazon/i, 'coffee'],
  [/ชานม|ชาไข่มุก|ชาเย็น|เครื่องดื่ม|น้ำปั่น|drink|^ชา|^น้ำ|น้ำเปล่า|น้ำดื่ม|น้ำอัดลม|โค้ก|coke|เบียร์|beer/i, 'drink'],
  [/lotus|โลตัส|makro|แม็คโคร|แมคโคร|big ?c|บิ๊กซี|tops|ท็อปส์|7-?11|เซเว่น|family ?mart|แฟมิลี่มาร์ท|cj ?more|lawson|ลอว์สัน|ซุปเปอร์|super ?market|grocer|ของสด|ตลาด|betagro|เบทาโกร|villa|วิลล่า|gourmet/i, 'cart'],
  [/อาหาร|ข้าว|กิน|ก๋วยเตี๋ยว|food|ขนม|ของกิน|มื้อ|ลูกชิ้น|หมู|ไก่|ส้มตำ|meal|snack|restaurant|ร้านอาหาร|delivery|เดลิเวอรี|grab ?food|line ?man|lineman|food ?panda/i, 'food'],
  [/เดินทาง|transport|travel ?fare|grab|bolt|วิน|รถ|bts|mrt|bus|train|แท็กซี่|taxi|น้ำมัน|fuel|gas|petrol|ทางด่วน|toll|จอดรถ|parking|ค่าตั๋วรถ/i, 'car'],
  [/ห้อง|เช่า|หอพัก|บ้าน|rent|condo|คอนโด/i, 'home'],
  [/3bb|fiber|ไฟเบอร์|เน็ตบ้าน|internet|wifi|ไวไฟ|เราเตอร์|router|broadband/i, 'wifi'],
  [/มือถือ|โทรศัพท์|ค่าโทร|ซิม|sim|เน็ต|ais|dtac|true ?move|ทรูมูฟ|mobile|phone/i, 'phone'],
  [/ค่าไฟ|ไฟฟ้า|ค่าน้ำ|ประปา|บิล|bill|utilit|electric|water/i, 'bill'],
  [/subscri|spotify|netflix|youtube|icloud|สมาชิก|premium|disney|chatgpt|claude/i, 'sub'],
  [/เกม|game|steam|playstation|nintendo|ps5|valorant|rov/i, 'game'],
  [/หูฟัง|gadget|อุปกรณ์|ไอที|\bit\b|คอม|มือถือใหม่|electronic|อิเล็กทรอนิกส์/i, 'gadget'],
  [/เสื้อผ้า|เสื้อ|กางเกง|กระโปรง|รองเท้า|clothing|clothes|fashion|shoes|uniqlo|ยูนิโคล่/i, 'shirt'],
  [/beauty|ความงาม|เครื่องสำอาง|cosmetic|สกินแคร์|skin ?care|makeup|เมคอัพ|ตัดผม|ทำผม|ร้านผม|ทำเล็บ|nail|สปา|spa|salon|ซาลอน|watsons|วัตสัน|eve ?and ?boy|อีฟแอนด์บอย/i, 'beauty'],
  [/ช้อป|shop|ของใช้|ผ้า|lazada|shopee|ของแต่ง|mall|มอลล์|ห้าง|central|เซ็นทรัล|emporium|siam|สยาม|robinson|โรบินสัน|ikea|อิเกีย/i, 'shop'],
  [/เรียน|หนังสือ|ค่าเทอม|การศึกษา|study|ติว|education|school|course|tuition|university|มหาลัย/i, 'study'],
  [/ยา|หมอ|โรงพยาบาล|สุขภาพ|health|คลินิก|ฟิตเนส|fitness|gym|ยิม|hospital|clinic|pharmacy|ทำฟัน|dental/i, 'health'],
  [/ของขวัญ|gift|ทำบุญ|บริจาค|ให้เพื่อน|donat|charity/i, 'gift'],
  [/เที่ยว|travel|trip|ตั๋ว|หนัง|บันเทิง|คอนเสิร์ต|entertain|movie|cinema|concert|ticket|major|sf ?cinema/i, 'fun'],
  [/แมว|หมา|สัตว์|pet/i, 'pet'],
  [/ผ่อน|หนี้|ยืม|กู้|loan|debt|credit|บัตรเครดิต|installment|งวด/i, 'loan'],
  [/ค่าธรรมเนียม|ธรรมเนียม|fee|ภาษี|tax|ค่าปรับ|ประกัน|insurance/i, 'fee'],
  [/เงินเดือน|salary|ที่บ้าน|ค่าขนม|พ่อ|แม่|income|pocket/i, 'salary'],
  [/เสริม|ฟรีแลนซ์|freelance|ขาย|งาน|โบนัส|bonus|side ?job|sell/i, 'work'],
  [/คืน|refund|ดอกเบี้ย|ปันผล|cashback|interest|dividend/i, 'refund'],
  [/โอน|transfer/i, 'transfer'],
  [/ออม|เก็บ|saving|ลงทุน|invest/i, 'saving'],
  [/^อื่น|other|misc/i, 'more']
];

const WALLET_LOOK = {
  Cash: { h: 152, ico: 'salary', lbl: 'เงินสด' },
  Bank: { h: 218, ico: 'bank', lbl: 'ธนาคาร' },
  'E-wallet': { h: 188, ico: 'phone', lbl: 'e-wallet' },
  Savings: { h: 40, ico: 'saving', lbl: 'เงินเก็บ' },
  Other: { h: 255, ico: 'more', lbl: 'อื่น ๆ' }
};
const walletLook = (w) => WALLET_LOOK[w.type] || WALLET_LOOK.Other;

function catIconKey(name) {
  for (const [re, key] of CAT_ICON_RULES) if (re.test(name || '')) return key;
  return null;
}
function catHue(name) {
  const key = catIconKey(name);
  if (key) return ICONS[key].h;
  let hue = 0;
  for (const ch of String(name || '')) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  return hue;
}
function catInitial(name) {
  return (String(name || '?').trim().replace(/^[เแโใไ]+/, '') || '?').slice(0, 1);
}
function svgIcon(key, size) {
  const s = size || 18;
  const span = h('span', { class: 'svg-ic', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[key].d}</svg>`;
  return span;
}
function catPillIcon(name, key) {
  key = key || catIconKey(name);
  const box = h('span', { class: 'ci-s', 'aria-hidden': 'true', style: name ? `--h:${catHue(name)}` : null });
  if (key) box.append(svgIcon(key, 16));
  else box.append(h('b', null, catInitial(name)));
  return box;
}
const presetIcon = (p) => catIconKey(p.label) || catIconKey(p.category);
