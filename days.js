// วันนี้วันอะไร: ป้ายบนหัวหน้าแรก + ตัวประจำวันบินผ่านจอ (โหลดหลัง sky.js ก่อน app.js ใช้ global scope ร่วมกัน: ชื่อขึ้นต้น TD_/td ห้ามซ้ำ)
// ทุกอย่างเล่นครั้งเดียวแล้วลบ element ทิ้ง ใช้แค่ transform/opacity (ไม่มี animation วนไม่รู้จบ)
'use strict';

// 'MM-DD': [ชื่อวัน, อีโมจิ, ท่า, เกร็ดสั้น ๆ, ตัวเลือก]
// ท่า: buzz = บินวนแบบแมลง, fly = บินโค้งข้ามฟ้า, swim = ว่ายเป็นคลื่น, walk = เดินเลียบขอบล่าง,
//      float = ลอยขึ้น, drift = ปลิวลง, burst = พลุแตก
// ตัวเลือก: { dir: 'r' } = ไปทางขวา (ค่าเริ่มต้นไปทางซ้าย เพราะอีโมจิสัตว์ส่วนใหญ่หันซ้าย), rot = เอียงกี่องศา, n = กี่ตัว
// ใช้อีโมจิรุ่นไม่เกิน Emoji 13 (มือถือ Android รุ่นเก่ายังแสดงได้)
const TD_FIXED = {
  '01-01': ['วันขึ้นปีใหม่', '🎆', 'burst', 'สวัสดีปีใหม่! ขอให้ปีนี้เงินเหลือเก็บเยอะ ๆ'],
  '01-04': ['วันอักษรเบรลล์โลก', '📖', 'float', 'วันเกิดหลุยส์ เบรลล์ ผู้คิดอักษรสำหรับคนตาบอด'],
  '01-13': ['วันการบินแห่งชาติ', '✈️', 'fly', 'วันที่ระลึกถึงการบินในประเทศไทย', { dir: 'r', rot: 45, n: 1 }],
  '01-16': ['วันครู', '🍎', 'float', 'ขอบคุณครูทุกคนที่สอนเรามา'],
  '01-17': ['วันพ่อขุนรามคำแหงมหาราช', '📜', 'float', 'ผู้ประดิษฐ์ลายสือไทย'],
  '01-18': ['วันกองทัพไทย', '🇹🇭', 'float', 'รำลึกถึงวันยุทธหัตถีของสมเด็จพระนเรศวรฯ'],
  '01-21': ['วันกอดแห่งชาติ (สหรัฐฯ)', '🤗', 'float', 'กอดคนที่รักสักทีวันนี้'],
  '01-24': ['วันการศึกษาสากล', '🎓', 'float', 'วันที่ UN ชวนให้ทุกคนได้เรียนหนังสือ'],
  '02-02': ['วันพื้นที่ชุ่มน้ำโลก', '🐸', 'walk', 'บึง หนอง ป่าชายเลน เป็นบ้านของสัตว์มากมาย'],
  '02-04': ['วันมะเร็งโลก', '🎗️', 'float', 'ตรวจสุขภาพประจำปีกันด้วยนะ'],
  '02-09': ['วันพิซซ่า', '🍕', 'drift', 'แบ่งคนละชิ้น หารกันใน TT Money ได้'],
  '02-12': ['วันดาร์วิน', '🐢', 'walk', 'วันเกิดชาร์ลส์ ดาร์วิน ผู้คิดทฤษฎีวิวัฒนาการ'],
  '02-13': ['วันวิทยุโลก', '📻', 'float', 'วิทยุยังเป็นสื่อที่คนฟังมากที่สุดในโลก'],
  '02-14': ['วันวาเลนไทน์', '💘', 'float', 'จะซื้อดอกไม้หรือช็อกโกแลต อย่าลืมจดนะ'],
  '02-21': ['วันภาษาแม่สากล', '🗣️', 'float', 'ภาษาไทยก็เป็นภาษาแม่ที่น่าภูมิใจ'],
  '02-24': ['วันศิลปินแห่งชาติ', '🎨', 'float', 'วันคล้ายวันพระราชสมภพของรัชกาลที่ 2'],
  '02-27': ['วันหมีขั้วโลก', '🐻‍❄️', 'walk', 'หมีขาวว่ายน้ำได้ไกลเป็นร้อยกิโล'],
  '03-01': ['วันยุติการเลือกปฏิบัติ', '🤝', 'float', 'ทุกคนเท่าเทียมกัน'],
  '03-03': ['วันสัตว์ป่าโลก', '🦌', 'walk', 'ช่วยกันดูแลสัตว์ป่าให้อยู่กับเราไปนาน ๆ'],
  '03-08': ['วันสตรีสากล', '💐', 'float', 'ส่งกำลังใจให้ผู้หญิงทุกคน'],
  '03-13': ['วันช้างไทย', '🐘', 'walk', 'ช้างเผือกเคยอยู่บนธงชาติสยาม'],
  '03-14': ['วันพาย (π)', '🥧', 'float', 'π ≈ 3.14 ตรงกับวันที่ 3/14 พอดี'],
  '03-15': ['วันสิทธิผู้บริโภคสากล', '🛒', 'walk', 'ซื้อของได้ไม่ตรงปก มีสิทธิ์ร้องเรียนนะ'],
  '03-20': ['วันความสุขสากล', '😊', 'float', 'วันนี้มีอะไรทำให้ยิ้มบ้าง'],
  '03-21': ['วันป่าไม้โลก', '🍃', 'drift', 'ต้นไม้หนึ่งต้นให้ออกซิเจนพอสำหรับคนหลายคน'],
  '03-22': ['วันน้ำโลก', '💧', 'drift', 'ปิดก๊อกตอนแปรงฟัน ประหยัดค่าน้ำได้ด้วย'],
  '03-23': ['วันอุตุนิยมวิทยาโลก', '☁️', 'fly', 'วันนี้อย่าลืมดูพยากรณ์อากาศ', { n: 2 }],
  '03-27': ['วันละครโลก', '🎭', 'float', 'ไปดูละครเวทีสักเรื่องไหม'],
  '04-01': ['วันเมษาหน้าโง่', '🃏', 'float', 'เจอข่าวแปลก ๆ วันนี้ เช็คก่อนเชื่อนะ'],
  '04-02': ['วันอนุรักษ์มรดกไทย', '🏯', 'float', 'วันคล้ายวันพระราชสมภพสมเด็จพระกนิษฐาธิราชเจ้า กรมสมเด็จพระเทพฯ'],
  '04-06': ['วันจักรี', '👑', 'float', 'วันสถาปนาราชวงศ์จักรี พ.ศ. 2325'],
  '04-07': ['วันอนามัยโลก', '🩺', 'float', 'ดื่มน้ำ นอนพอ ขยับตัวบ้างนะ'],
  '04-12': ['วันมนุษย์ขึ้นสู่อวกาศ', '🚀', 'float', 'ยูริ กาการิน ขึ้นอวกาศเป็นคนแรก พ.ศ. 2504', { rot: -45, n: 1 }],
  '04-13': ['วันสงกรานต์ · วันผู้สูงอายุ', '💦', 'drift', 'รดน้ำดำหัวผู้ใหญ่ อย่าลืมงบเที่ยวสงกรานต์'],
  '04-14': ['วันสงกรานต์ · วันครอบครัว', '🌼', 'drift', 'วันที่ได้อยู่พร้อมหน้ากับครอบครัว'],
  '04-15': ['วันสงกรานต์', '🔫', 'drift', 'ชุ่มฉ่ำ! เก็บมือถือใส่ซองกันน้ำด้วย'],
  '04-22': ['วันคุ้มครองโลก', '🌍', 'float', 'พกถุงผ้า ลดถุงพลาสติก'],
  '04-23': ['วันหนังสือโลก', '📚', 'float', 'เดือนนี้อ่านหนังสือไปกี่เล่มแล้ว'],
  '04-25': ['วันเพนกวินโลก', '🐧', 'walk', 'เพนกวินจักรพรรดิสูงได้ถึงเอวเรา'],
  '04-29': ['วันเต้นรำสากล', '💃', 'float', 'เปิดเพลงแล้วขยับตัวกันหน่อย'],
  '04-30': ['วันแจ๊สสากล', '🎷', 'float', 'ฟังแจ๊สเบา ๆ ตอนจดรายจ่ายก็ดีนะ'],
  '05-01': ['วันแรงงาน', '🛠️', 'float', 'ขอบคุณตัวเองที่ทำงานหนักมาตลอด'],
  '05-03': ['วันเสรีภาพสื่อมวลชนโลก', '📰', 'drift', 'อ่านข่าวจากหลายแหล่งก่อนแชร์'],
  '05-04': ['วันฉัตรมงคล', '👑', 'float', 'วันบรมราชาภิเษกของรัชกาลที่ 10'],
  '05-08': ['วันกาชาดโลก', '🩸', 'float', 'บริจาคเลือดได้ทุก 3 เดือน'],
  '05-18': ['วันพิพิธภัณฑ์สากล', '🏛️', 'float', 'หลายพิพิธภัณฑ์เข้าฟรีวันนี้'],
  '05-20': ['วันผึ้งโลก', '🐝', 'buzz', 'อาหาร 1 ใน 3 ที่เรากินพึ่งผึ้งช่วยผสมเกสร'],
  '05-21': ['วันชาสากล', '🍵', 'float', 'ชงชาดื่มเองที่บ้าน ถูกกว่าซื้อนะ'],
  '05-22': ['วันความหลากหลายทางชีวภาพ', '🦋', 'buzz', 'โลกมีสิ่งมีชีวิตหลายล้านชนิด'],
  '05-23': ['วันเต่าโลก', '🐢', 'walk', 'เต่าบางชนิดอายุยืนกว่า 100 ปี'],
  '05-31': ['วันงดสูบบุหรี่โลก', '🚭', 'float', 'เลิกบุหรี่ได้ เงินเหลือเก็บเพิ่มทุกเดือน'],
  '06-01': ['วันดื่มนมโลก', '🥛', 'float', 'นมแก้วนี้นับเป็นหมวดอาหารนะ'],
  '06-03': ['วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี', '💜', 'float', 'วันหยุดราชการ'],
  '06-05': ['วันสิ่งแวดล้อมโลก', '🌱', 'drift', 'ลดใช้ของครั้งเดียวทิ้งกันเถอะ'],
  '06-08': ['วันทะเลโลก', '🐋', 'swim', 'วาฬสีน้ำเงินคือสัตว์ที่ใหญ่ที่สุดเท่าที่เคยมีมา', { n: 1 }],
  '06-14': ['วันผู้บริจาคโลหิตโลก', '🩸', 'float', 'เลือด 1 ถุงช่วยชีวิตได้ถึง 3 คน'],
  '06-18': ['วันซูชิสากล', '🍣', 'drift', 'มื้อนี้หารกับเพื่อนหรือเปล่า'],
  '06-21': ['วันดนตรีโลก', '🎵', 'float', 'วันที่กลางวันยาวที่สุดของซีกโลกเหนือด้วย'],
  '06-26': ['วันสุนทรภู่', '🖋️', 'float', 'กวีเอกผู้แต่งพระอภัยมณี'],
  '07-01': ['วันลูกเสือแห่งชาติ', '⛺', 'float', 'รัชกาลที่ 6 ทรงตั้งกองลูกเสือ พ.ศ. 2454'],
  '07-02': ['วันยูเอฟโอโลก', '🛸', 'fly', 'คืนนี้ลองแหงนดูท้องฟ้า เผื่อเจออะไร', { n: 1 }],
  '07-07': ['วันช็อกโกแลตโลก', '🍫', 'drift', 'ช็อกโกแลตชิ้นนี้นับเป็นของหวานนะ'],
  '07-11': ['วันประชากรโลก', '🌏', 'float', 'ตอนนี้โลกมีคนมากกว่า 8 พันล้านคน'],
  '07-17': ['วันอีโมจิโลก', '😄', 'float', 'อีโมจิที่เธอใช้บ่อยที่สุดคืออะไร'],
  '07-28': ['วันเฉลิมพระชนมพรรษา ร.10', '💛', 'float', 'วันหยุดราชการ'],
  '07-29': ['วันเสือโคร่งโลก', '🐅', 'walk', 'ป่าห้วยขาแข้งเป็นบ้านของเสือโคร่งไทย'],
  '07-30': ['วันมิตรภาพสากล', '🤝', 'float', 'ทักเพื่อนสนิทสักคนวันนี้'],
  '08-08': ['วันแมวโลก', '🐈', 'walk', 'แมวนอนวันละ 12-16 ชั่วโมง'],
  '08-10': ['วันสิงโตโลก', '🦁', 'walk', 'สิงโตเป็นแมวชนิดเดียวที่อยู่กันเป็นฝูง'],
  '08-12': ['วันแม่แห่งชาติ · วันช้างโลก', '🌼', 'drift', 'ดอกมะลิคือดอกไม้วันแม่ โทรหาแม่หน่อยนะ'],
  '08-13': ['วันคนถนัดซ้ายสากล', '🤚', 'float', 'คนถนัดซ้ายมีประมาณ 1 ใน 10'],
  '08-18': ['วันวิทยาศาสตร์แห่งชาติ', '🔭', 'float', 'รัชกาลที่ 4 ทรงคำนวณสุริยุปราคาที่หว้ากอได้แม่นยำ'],
  '08-19': ['วันถ่ายภาพโลก', '📷', 'float', 'ถ่ายรูปท้องฟ้าวันนี้เก็บไว้สักรูป'],
  '08-20': ['วันยุงโลก', '🦟', 'buzz', 'วันที่หมอรอสส์พบว่ายุงเป็นพาหะของมาลาเรีย'],
  '08-26': ['วันสุนัข', '🐕', 'walk', 'กอดน้องหมาสักทีวันนี้'],
  '09-08': ['วันรู้หนังสือสากล', '✏️', 'float', 'อ่านออกเขียนได้ คือประตูสู่ทุกอย่าง'],
  '09-16': ['วันโอโซนโลก', '🌤️', 'float', 'ชั้นโอโซนกำลังค่อย ๆ ฟื้นตัวกลับมา'],
  '09-19': ['วันพูดแบบโจรสลัด', '🏴‍☠️', 'swim', 'อาร์ร์ร์! วันนี้เก็บสมบัติเข้ากระเป๋าออมเงินหน่อย', { n: 1 }],
  '09-20': ['วันเยาวชนแห่งชาติ', '🌟', 'float', 'วันพระราชสมภพของรัชกาลที่ 5 และรัชกาลที่ 8'],
  '09-21': ['วันสันติภาพสากล', '🕊️', 'fly', 'ขอให้โลกสงบสุข', { n: 2 }],
  '09-22': ['วันแรดโลก · วันปลอดรถ', '🦏', 'walk', 'วันนี้ลองเดินหรือปั่นจักรยานแทนรถดูไหม'],
  '09-24': ['วันมหิดล', '🏥', 'float', 'รำลึกถึงพระบิดาแห่งการแพทย์แผนปัจจุบันของไทย'],
  '09-27': ['วันท่องเที่ยวโลก', '🧳', 'fly', 'ทริปหน้าไปไหนดี ตั้งงบไว้ก่อนเลย', { n: 1 }],
  '09-29': ['วันหัวใจโลก', '❤️', 'float', 'เดินวันละ 30 นาทีดีต่อหัวใจ'],
  '10-01': ['วันกาแฟสากล · วันผู้สูงอายุสากล', '☕', 'float', 'เดือนนี้ค่ากาแฟไปเท่าไหร่แล้ว ลองดูในหน้ารายการ'],
  '10-04': ['วันสัตว์โลก', '🐾', 'walk', 'วันนักบุญฟรานซิส ผู้รักสัตว์'],
  '10-05': ['วันครูโลก', '🍎', 'float', 'ครูคนไหนที่เธอยังจำได้ถึงตอนนี้'],
  '10-08': ['วันปลาหมึกโลก', '🐙', 'swim', 'ปลาหมึกยักษ์มี 3 หัวใจ'],
  '10-13': ['วันนวมินทรมหาราช', '💛', 'float', 'รำลึกถึงรัชกาลที่ 9'],
  '10-16': ['วันอาหารโลก', '🍚', 'float', 'กินให้หมดจาน ไม่ทิ้งอาหาร'],
  '10-21': ['วันพยาบาลแห่งชาติ', '💉', 'float', 'ขอบคุณพยาบาลทุกคน'],
  '10-23': ['วันปิยมหาราช', '🌹', 'float', 'รำลึกถึงรัชกาลที่ 5 ผู้ทรงเลิกทาส'],
  '10-24': ['วันสหประชาชาติ', '🇺🇳', 'float', 'UN ก่อตั้ง พ.ศ. 2488'],
  '10-31': ['วันฮาโลวีน', '🦇', 'fly', 'ค้างคาวบินว่อน คืนนี้ระวังผีหลอกนะ', { n: 3 }],
  '11-01': ['วันวีแกนโลก', '🥦', 'drift', 'มื้อผักวันนี้ ดีต่อใจและกระเป๋าเงิน'],
  '11-13': ['วันใจดีโลก', '💗', 'float', 'ทำเรื่องดีเล็ก ๆ ให้ใครสักคนวันนี้'],
  '11-14': ['วันเบาหวานโลก', '🧋', 'float', 'ลดหวานสักแก้ว ประหยัดเงินด้วย'],
  '11-19': ['วันส้วมโลก', '🧻', 'drift', 'ส้วมสะอาด ช่วยลดโรคได้เยอะมาก'],
  '11-20': ['วันเด็กสากล', '🧸', 'float', 'วันที่ UN รับรองอนุสัญญาว่าด้วยสิทธิเด็ก'],
  '11-21': ['วันโทรทัศน์โลก · วันทักทายโลก', '👋', 'float', 'ทักทายคนรอบตัวสัก 10 คนวันนี้'],
  '12-01': ['วันเอดส์โลก', '🎗️', 'float', 'ตรวจเลือดเป็นเรื่องปกติ ไม่ต้องอาย'],
  '12-03': ['วันคนพิการสากล', '♿', 'float', 'เมืองที่ดีคือเมืองที่ทุกคนไปไหนมาไหนได้'],
  '12-04': ['วันคุกกี้ (สหรัฐฯ)', '🍪', 'drift', 'อบคุกกี้เองถูกกว่าซื้อไหมนะ'],
  '12-05': ['วันพ่อแห่งชาติ · วันดินโลก', '🌻', 'drift', 'รำลึกถึงรัชกาลที่ 9 ดอกพุทธรักษาคือดอกไม้วันพ่อ'],
  '12-10': ['วันรัฐธรรมนูญ · วันสิทธิมนุษยชน', '📜', 'float', 'รัฐธรรมนูญฉบับถาวรฉบับแรกของไทย พ.ศ. 2475'],
  '12-11': ['วันภูเขาสากล', '🏔️', 'float', 'ดอยอินทนนท์สูง 2,565 เมตร สูงที่สุดในไทย'],
  '12-13': ['คืนฝนดาวตกเจมินิดส์', '🌠', 'fly', 'ฝนดาวตกที่สวยที่สุดของปี ดูหลังสี่ทุ่ม', { dir: 'r', rot: 20, n: 3 }],
  '12-24': ['คืนคริสต์มาสอีฟ', '⛄', 'drift', 'ทำของขวัญเอง ประหยัดแถมน่ารัก'],
  '12-25': ['วันคริสต์มาส', '🎄', 'drift', 'เมอร์รี่คริสต์มาส!'],
  '12-31': ['วันสิ้นปี', '🎆', 'burst', 'ปีนี้ผ่านไปแล้ว เก่งมาก! อย่าลืมดูสรุปทั้งปี']
};

// วันที่เลื่อนไปทุกปี: [เดือน, วันในสัปดาห์ (0 = อาทิตย์), ครั้งที่, ข้อมูลเหมือนข้างบน]
const TD_RULES = [
  [1, 6, 2, ['วันเด็กแห่งชาติ', '🎈', 'float', 'เสาร์ที่สองของเดือนมกราคม พาเด็ก ๆ ไปเที่ยวกัน']]
];

// วันที่ไม่มีวันสำคัญ: สีประจำวันแบบไทย ลอยหัวใจสีของวันขึ้นไป
const TD_WEEK = [
  ['แดง', '❤️'], ['เหลือง', '💛'], ['ชมพู', '💗'], ['เขียว', '💚'], ['ส้ม', '🧡'], ['ฟ้า', '💙'], ['ม่วง', '💜']
];
const TD_WEEKDAY = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

function todayDay(now) {
  now = now || new Date();
  const m = now.getMonth() + 1, d = now.getDate(), wd = now.getDay();
  const nth = Math.ceil(d / 7);
  for (const r of TD_RULES) if (r[0] === m && r[1] === wd && r[2] === nth) return tdPack(r[3], true);
  const hit = TD_FIXED[String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')];
  if (hit) return tdPack(hit, true);
  const c = TD_WEEK[wd];
  return tdPack([`วัน${TD_WEEKDAY[wd]} สี${c[0]}`, c[1], 'float', `สีประจำวัน${TD_WEEKDAY[wd]}คือสี${c[0]} ใส่สีนี้แล้วเฮง (ตามความเชื่อนะ)`, { n: 2 }], false);
}
const tdPack = (a, special) => ({ name: a[0], emoji: a[1], move: a[2], note: a[3], opt: a[4] || {}, special });

// ---------- ตัวประจำวันบินผ่าน ----------
// ทุกท่าคำนวณเส้นทางเป็นจุด ๆ ในเครื่อง (เส้นโค้งนุ่ม ไม่ใช่เส้นตรง) แล้วให้ WAAPI เล่นครั้งเดียว
// ลอยอยู่เหนือการ์ด (z-index ระดับเดียวกับลำแสงดวงอาทิตย์) แต่อยู่ใต้แผ่นจด และซ่อนทันทีถ้าแผ่นจดเปิด
const tdRand = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.random() * (hi - lo); };
const tdEase = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);   // ease-in-out: ออกตัวนุ่ม ถึงปลายทางนุ่ม
function tdLayer() {
  let L = document.querySelector('.day-fx');
  if (!L) { L = document.createElement('div'); L.className = 'day-fx'; L.setAttribute('aria-hidden', 'true'); document.body.appendChild(L); }
  return L;
}
// สร้างเส้นทางตามท่า: คืน [{x, y, r, s, o}] (ตำแหน่ง px, หมุน, ขนาด, ความทึบ) + ระยะเวลา
function tdPath(move, W, H, i, opt) {
  const pts = [], N = 28, left = opt.dir !== 'r';
  const sx = left ? W + 30 : -30, ex = left ? -50 : W + 50;
  const fade = (t) => (t < 0.06 ? t / 0.06 : t > 0.92 ? (1 - t) / 0.08 : 1);
  const top = 70, bottom = Math.max(top + 80, H - 150);   // ไม่บินทับแถบเมนูด้านล่าง
  let dur = 4200;
  if (move === 'buzz') {
    // แมลง: บินไปเป็นช่วง ๆ หยุดวนตรงจุดเดิมแป๊บนึง (สองครั้ง) แล้วพุ่งต่อ ส่ายขึ้นลงถี่ ๆ
    const y0 = tdRand(top + 40, Math.min(bottom, top + 260)), M = 64;
    const stall = (t, s) => Math.min(Math.max(t - s, 0), 0.12) * 0.85;   // ช่วงวน: แทบไม่ไปไหน
    const g = (t) => t - stall(t, 0.3) - stall(t, 0.62);
    for (let k = 0; k <= M; k++) {
      const t = k / M;
      const x = sx + (ex - sx) * (g(t) / g(1));
      const y = y0 + Math.sin(t * 38 + i) * 9 + Math.sin(t * 7) * 30 + tdRand(-5, 5);
      pts.push({ x, y, r: tdRand(-14, 14), s: 1, o: fade(t) });
    }
    dur = 4600;
  } else if (move === 'fly') {
    // บินโค้งข้ามฟ้าเป็นฝูงแบบหัวลูกศร ตัวตามเล็กกว่านิด
    const y0 = top + 20 + i * 26, arc = tdRand(40, 70);
    for (let k = 0; k <= N; k++) {
      const t = k / N, p = tdEase(t);
      pts.push({ x: sx + (ex - sx) * p + (left ? 1 : -1) * i * 34, y: y0 + Math.sin(p * Math.PI) * -arc + Math.sin(t * 18) * 5 + arc, r: Math.sin(t * 18) * 6, s: 1 - i * 0.12, o: fade(t) });
    }
    dur = 4400;
  } else if (move === 'swim') {
    const y0 = tdRand(top + 120, bottom - 60);
    for (let k = 0; k <= N; k++) {
      const t = k / N, p = tdEase(t), w = Math.sin(t * Math.PI * 4 + i);
      pts.push({ x: sx + (ex - sx) * p + i * 60, y: y0 + w * 22 + i * 30, r: Math.cos(t * Math.PI * 4 + i) * -12, s: 1 - i * 0.2, o: fade(t) });
    }
    dur = 5400;
  } else if (move === 'walk') {
    // เดินเลียบเหนือแถบเมนู ตัวเด้งขึ้นลงตามก้าว
    const y0 = bottom + 40;
    for (let k = 0; k <= N * 2; k++) {
      const t = k / (N * 2);
      pts.push({ x: sx + (ex - sx) * t + i * 46, y: y0 - Math.abs(Math.sin(t * Math.PI * 14)) * 10, r: Math.sin(t * Math.PI * 14) * 5, s: 1 - i * 0.18, o: fade(t) });
    }
    dur = 6200;
  } else if (move === 'drift') {
    // ปลิวลงจากหัวจอแบบใบไม้ ส่ายซ้ายขวาและหมุนช้า ๆ
    const x0 = W * (0.12 + 0.76 * ((i * 0.37 + Math.random() * 0.2) % 1)), sway = tdRand(24, 44), spin = tdRand(-160, 160);
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      pts.push({ x: x0 + Math.sin(t * Math.PI * 3 + i) * sway, y: -40 + (bottom + 40) * t, r: spin * t + Math.sin(t * 9) * 14, s: 0.8 + (i % 3) * 0.12, o: fade(t) });
    }
    dur = tdRand(5200, 6400);
  } else {   // float: ลอยขึ้นจากล่างจอแบบลูกโป่ง แกว่งเบา ๆ
    const x0 = W * (0.2 + 0.6 * ((i * 0.41 + Math.random() * 0.15) % 1)), sway = tdRand(14, 26);
    for (let k = 0; k <= N; k++) {
      const t = k / N, p = 1 - Math.pow(1 - t, 1.4);
      pts.push({ x: x0 + Math.sin(t * Math.PI * 2.5 + i) * sway, y: bottom + 20 - (bottom - top + 60) * p, r: Math.sin(t * Math.PI * 2.5 + i) * 8, s: 0.85 + (i % 2) * 0.2, o: fade(t) });
    }
    dur = tdRand(5000, 6000);
  }
  return { pts, dur };
}
function tdFrames(pts, rot) {
  return pts.map((p) => ({
    transform: `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${(p.r + rot).toFixed(1)}deg) scale(${p.s.toFixed(2)})`,
    opacity: Math.max(0, Math.min(1, p.o)).toFixed(2)
  }));
}
// พลุ: ลูกพลุพุ่งขึ้น แล้วแตกเป็นประกายรอบ ๆ (ทำ 3 ลูก ห่างกัน)
function tdBurst(L, emoji, W) {
  for (let b = 0; b < 3; b++) {
    const cx = W * (0.22 + 0.28 * b) + tdRand(-20, 20), cy = tdRand(110, 220), delay = b * 420;
    const rocket = document.createElement('i');
    rocket.className = 'df-spark'; L.appendChild(rocket);
    const ra = rocket.animate([
      { transform: `translate3d(${cx}px, ${cy + 260}px, 0) scale(.6)`, opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { transform: `translate3d(${cx}px, ${cy}px, 0) scale(1)`, opacity: 1 }
    ], { duration: 520, delay, easing: 'cubic-bezier(.2, .7, .3, 1)' });
    ra.onfinish = ra.oncancel = () => rocket.remove();
    const big = document.createElement('i');
    big.className = 'df'; big.textContent = emoji; L.appendChild(big);
    const ba = big.animate([
      { transform: `translate3d(${cx}px, ${cy}px, 0) scale(.2)`, opacity: 0 },
      { transform: `translate3d(${cx}px, ${cy}px, 0) scale(1.5)`, opacity: 1, offset: 0.3 },
      { transform: `translate3d(${cx}px, ${cy + 30}px, 0) scale(1.8)`, opacity: 0 }
    ], { duration: 1200, delay: delay + 480, easing: 'cubic-bezier(.05, .7, .1, 1)', fill: 'backwards' });
    ba.onfinish = ba.oncancel = () => big.remove();
    for (let k = 0; k < 8; k++) {
      const sp = document.createElement('i');
      sp.className = 'df-spark'; L.appendChild(sp);
      const a = (k / 8) * Math.PI * 2, r = tdRand(56, 84);
      const sa = sp.animate([
        { transform: `translate3d(${cx}px, ${cy}px, 0) scale(1)`, opacity: 1 },
        { transform: `translate3d(${(cx + Math.cos(a) * r * 0.8).toFixed(1)}px, ${(cy + Math.sin(a) * r * 0.8).toFixed(1)}px, 0) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate3d(${(cx + Math.cos(a) * r).toFixed(1)}px, ${(cy + Math.sin(a) * r + 26).toFixed(1)}px, 0) scale(.3)`, opacity: 0 }
      ], { duration: 1100, delay: delay + 500, easing: 'cubic-bezier(.1, .7, .3, 1)' });
      sa.onfinish = sa.oncancel = () => sp.remove();
    }
  }
}
// ปล่อยตัวประจำวัน (เรียกตอนเปิดแอพ และตอนแตะป้าย) ถ้ายังบินอยู่ไม่ปล่อยซ้อน
function dayFly(now) {
  if (document.hidden || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || !document.body.animate) return;
  const L = tdLayer();
  if (L.childElementCount) return;
  const day = todayDay(now), W = innerWidth, H = innerHeight;
  if (day.move === 'burst') { tdBurst(L, day.emoji, W); return; }
  const def = { buzz: 2, fly: 3, swim: 2, walk: 1, drift: 6, float: 3 }[day.move] || 2;
  const n = day.opt.n || def;
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i');
    el.className = 'df' + (day.move === 'buzz' ? ' df-sm' : '');
    el.textContent = day.emoji;
    L.appendChild(el);
    const { pts, dur } = tdPath(day.move, W, H, i, day.opt);
    // ตัวตามออกช้ากว่านิด (หน่วงรวมไม่เกิน ~0.5 วิ) ให้ดูเป็นฝูง ไม่ออกพร้อมกันเป๊ะ
    const stag = day.move === 'drift' ? 90 : day.move === 'fly' ? 140 : 240;
    const a = el.animate(tdFrames(pts, day.opt.rot || 0), { duration: dur, delay: i * stag, easing: 'linear', fill: 'backwards' });
    a.onfinish = a.oncancel = () => el.remove();
  }
}
// ต้อนรับตอนเปิดแอพ: รอให้หน้าวาดเสร็จและดาวตกผ่านไปก่อน
function dayFlyWelcome() { setTimeout(() => { if (!document.body.classList.contains('sheet-open')) dayFly(new Date()); }, 2600); }

// ================= ธีมเทศกาล/ฤดูของแผ่นจด =================
// ตั้ง #sheet[data-season] (CSS ใส่สีเน้น + ของประดับนิ่ง ๆ ผ่าน ::before/::after ซึ่งไม่ถูกลบตอน renderSheet วาดใหม่)
// แล้วตอนเปิดแผ่นจด ของประจำเทศกาลร่วงลงมา "ครั้งเดียว" (seasonFall) จบแล้วลบทิ้ง ไม่มี animation วน
// fest = เทศกาล (เปลี่ยนสีปุ่มบันทึกด้วย), ฤดู = ประดับเบา ๆ อย่างเดียว
// up = ลอยขึ้นแทนร่วงลง (โคมลอย)  rate = ความเร็วตก (1 = ปกติ, ฝนตกเร็วกว่า)
const SZ_THEMES = {
  halloween: { fest: 1, fall: ['🎃', '👻', '🦇', '🍬', '🎃', '🦇'], deco: ['🕸️ 🎃', '👻 🦇'], n: 12 },
  christmas: { fest: 1, fall: ['❄️', '❄️', '❄️', '🎁', '⭐', '❄️'], deco: ['🎄 🔔', '🎁 ⭐'], n: 16 },
  newyear: { fest: 1, fall: ['🎉', '✨', '🎊', '⭐', '✨'], deco: ['🎆 🥂', '🎉 ✨'], n: 14 },
  valentine: { fest: 1, fall: ['💕', '💗', '🌹', '💌', '💗'], deco: ['💌 🌹', '💕 💗'], n: 12 },
  cny: { fest: 1, fall: ['🧧', '🍊', '✨', '🧧', '🏮'], deco: ['🏮 🧧', '🍊 🏮'], n: 12 },
  songkran: { fest: 1, fall: ['💧', '💦', '🌼', '💧', '💦'], deco: ['💦 🌼', '🔫 💧'], n: 14, rate: 1.25 },
  loykrathong: { fest: 1, fall: ['🏮', '✨', '🏮', '✨'], deco: ['🌕 🕯️', '🌸 ✨'], n: 10, up: 1 },
  hot: { fall: ['☀️', '🍉', '🥭', '🌴'], deco: ['', '☀️'], n: 6, up: 1 },
  rainy: { fall: ['💧', '💧', '💧', '☂️'], deco: ['', '🌧️'], n: 10, rate: 1.5 },
  cool: { fall: ['🍃', '🍂', '🍃', '🍂'], deco: ['', '🍃'], n: 7 }
};
// ตรุษจีนเลื่อนทุกปีตามจันทรคติจีน จึงใช้ตารางวันจริง (เดือนเริ่มที่ 1)
const SZ_CNY = { 2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19], 2035: [2, 8] };
// ลอยกระทง = คืนเพ็ญเดือน 12 ใช้คืนพระจันทร์เต็มดวงช่วง 25 ต.ค.–30 พ.ย. ตามเวลา 21:00 กรุงเทพฯ (14:00 UTC) คำนวณจาก moonPhase ใน sky.js
const szFullMoonNov = {};
function szLoyDay(y) {
  if (szFullMoonNov[y] == null) {
    let best = [10, 1], bestLit = -1;
    for (let t = Date.UTC(y, 9, 25, 14), end = Date.UTC(y, 10, 30, 14); t <= end; t += 86400000) {
      const dt = new Date(t), l = moonPhase(dt).lit;
      if (l > bestLit) { bestLit = l; best = [dt.getUTCMonth(), dt.getUTCDate()]; }
    }
    szFullMoonNov[y] = best;
  }
  return new Date(y, szFullMoonNov[y][0], szFullMoonNov[y][1]);
}
const szDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const szIn = (now, from, to) => { const t = szDay(now); return t >= from && t <= to; };
const szAdd = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function seasonNow(now) {
  if (window.DEMO && window.DEMO.season) return window.DEMO.season === 'none' ? null : window.DEMO.season;   // ปุ่มลองธีมใน demo.html
  now = now || new Date();
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate(), md = m * 100 + d;
  if (md >= 1230 || md <= 103) return 'newyear';
  if (md >= 1218) return 'christmas';
  if (md >= 1024 && md <= 1031) return 'halloween';
  const cny = SZ_CNY[y];
  if (cny) { const c = new Date(y, cny[0] - 1, cny[1]); if (szIn(now, szAdd(c, -2), szAdd(c, 3))) return 'cny'; }
  if (md >= 210 && md <= 214) return 'valentine';
  if (md >= 411 && md <= 416) return 'songkran';
  if (m === 10 || m === 11 || m === 12) { const l = szLoyDay(y); if (szIn(now, szAdd(l, -3), szAdd(l, 1))) return 'loykrathong'; }
  // ฤดูของไทย (กรมอุตุฯ): ร้อน กลาง ก.พ.-กลาง พ.ค., ฝน กลาง พ.ค.-กลาง ต.ค., หนาว กลาง ต.ค.-กลาง ก.พ.
  if (md >= 215 && md <= 514) return 'hot';
  if (md >= 515 && md <= 1014) return 'rainy';
  return 'cool';
}
// ใส่ธีมให้แผ่นจด (เรียกทุกครั้งที่เปิด จะได้เปลี่ยนตามวันจริง)
function seasonApply(sheet) {
  if (!sheet) return null;
  const k = seasonNow(), th = k && SZ_THEMES[k];
  if (!th) { delete sheet.dataset.season; delete sheet.dataset.fest; delete sheet.dataset.decoL; delete sheet.dataset.decoR; return null; }
  sheet.dataset.season = k;
  if (th.fest) sheet.dataset.fest = '1'; else delete sheet.dataset.fest;
  sheet.dataset.decoL = th.deco[0]; sheet.dataset.decoR = th.deco[1];
  return th;
}
function szLayer() {
  let L = document.querySelector('.season-fx');
  if (!L) { L = document.createElement('div'); L.className = 'season-fx'; L.setAttribute('aria-hidden', 'true'); document.body.appendChild(L); }
  return L;
}
// ของร่วงครั้งเดียวตอนเปิดแผ่นจด: ปล่อยเหลื่อมกันไม่เกิน ~0.5 วิ แกว่งซ้ายขวาเป็นคลื่น แล้วจางหายก่อนถึงแป้นตัวเลข
function seasonFall(delay) {
  if ((window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || !document.body.animate) return;
  const k = seasonNow(), th = k && SZ_THEMES[k];
  if (!th) return;
  const L = szLayer();
  L.replaceChildren();
  const W = innerWidth, H = innerHeight, rate = th.rate || 1;
  const floor = H * 0.5;   // ประมาณขอบบนของแป้นตัวเลข: จางหายตรงนี้ ไม่บังปุ่ม
  for (let i = 0; i < th.n; i++) {
    const el = document.createElement('i');
    el.className = 'sz';
    el.textContent = th.fall[i % th.fall.length];
    L.appendChild(el);
    // กระจายตำแหน่งเริ่มให้ทั่วจอ (แบ่งช่อง + สุ่มในช่อง) ไม่กองรวมกัน
    const x0 = W * ((i + 0.15 + Math.random() * 0.7) / th.n), sway = 10 + Math.random() * 22;
    const spin = (Math.random() - 0.5) * (k === 'rainy' || k === 'songkran' ? 20 : 220);
    const sc = 0.7 + Math.random() * 0.55, y0 = th.up ? floor + 40 : -30, y1 = th.up ? 40 : floor + Math.random() * 60;
    const frames = [], N = 10;
    for (let s = 0; s <= N; s++) {
      const t = s / N, p = th.up ? 1 - Math.pow(1 - t, 1.6) : t * t * (3 - 2 * t) * 0.35 + t * 0.65;   // ตกแบบมีน้ำหนัก: ออกตัวนุ่มแล้วเร็วขึ้น
      const x = x0 + Math.sin(t * Math.PI * 2 + i) * sway, y = y0 + (y1 - y0) * p;
      frames.push({
        transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(spin * t).toFixed(1)}deg) scale(${sc.toFixed(2)})`,
        opacity: t < 0.1 ? (t / 0.1).toFixed(2) : t > 0.75 ? ((1 - t) / 0.25).toFixed(2) : 1
      });
    }
    const dur = (1700 + Math.random() * 700) / rate;
    const a = el.animate(frames, { duration: dur, delay: (delay || 0) + Math.random() * 480, easing: 'linear', fill: 'backwards' });
    a.onfinish = a.oncancel = () => el.remove();
  }
}
// ปิดแผ่นจด: ของที่ยังร่วงอยู่หายทันที (ไม่ค้างลอยทับหน้าแรก)
function seasonClear() { const L = document.querySelector('.season-fx'); if (L) L.replaceChildren(); }
