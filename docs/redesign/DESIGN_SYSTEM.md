# TT Money v3 — Design System (Option C: Celestial Folio & Command Sheet)

> **เอกสารอ้างอิงสำหรับโมเดลผู้พัฒนา (Implementation Handoff)**  
> แนวทางที่เจ้าของเลือก: **Option C — Celestial Folio & Command Sheet** โดย **คงลูกเล่น (Delights) เดิมของแอพไว้ครบ 100%**  
> เป้าหมายหน้าจอหลัก: มือถือ `375px–390px` (Mobile-first PWA), รองรับทั้ง Light Mode, Dark Mode และ `prefers-reduced-motion`  
> กฎเหล็ก: **Vanilla CSS เท่านั้น** (ห้ามใช้ Tailwind หรือ CSS framework) และห้ามทำลาย contract ของ `tools/build-demo.py`

---

## 1. อัตลักษณ์งานดีไซน์ (Design Philosophy)

TT Money v3 ผสาน 2 อัตลักษณ์เดิมของแอพให้เป็นหนึ่งเดียวโดยไม่ปะทะกัน:
1. **Celestial Horizon (ด้านบนสุด & แรงโน้มถ่วง):** ท้องฟ้าดาราศาสตร์จริงที่คำนวณในเครื่อง (`sky.js`) — ดวงจันทร์ตามข้างขึ้นข้างแรม, ระบบสุริยะ, ดาวตก, สีประจำวัน (`--pig`) และหลุมดำ **Gargantua** เป็นศูนย์กลางการจดรายการ
2. **Swiss-Passbook Folio (แผ่นสมุดบัญชีด้านล่าง):** พื้นกระดาษสีอุ่น (`#F1F2EE`) / โหมดมืด Slate ลึก (`#0B0D12`), หมึกกรมท่า (`#12213F`), ทองเหลือง (`#F4C75F`), ตัวเลข `tabular-nums` คมชัด และโครงสร้างเส้นขอบบางระดับ 1px

---

## 2. Color Tokens & CSS Variables (`css/tokens.css`)

> **⚠️ กฎบังคับสำหรับ `tools/build-demo.py`:**  
> บล็อก Dark Mode **ต้อง** ขึ้นต้นด้วย `@media (prefers-color-scheme: dark) {\n  :root {` และปิดด้วย `\n  }\n}` ตามรูปแบบด้านล่างเป๊ะ ๆ เพื่อให้ regex `dark_pat` ใน `tools/build-demo.py` ทำงานได้

```css
:root {
  /* Surfaces — Warm Paper Passbook */
  --bg: #F1F2EE;
  --surface: #F7F8F5;
  --surface-2: #FFFFFF;

  /* Ink & Text */
  --ink: #12213F;
  --ink-2: #2A3D6B;
  --on-ink: #FFFFFF;
  --text: #13161C;
  --muted: #646B76;

  /* Borders & Hairlines */
  --line: #DCDFD7;
  --rule: #E7E9E3;
  --border-card: rgba(18, 33, 63, 0.085);

  /* Semantic Finance Colors (WCAG AA >= 4.5:1) */
  --red: #C0352E;
  --red-soft: rgba(192, 53, 46, 0.10);
  --seg-exp: #C0352E;
  --green: #137A4E;
  --green-soft: rgba(19, 122, 78, 0.10);
  --seg-inc: #137A4E;
  --amber: #B06A0C;
  --warn-bg: #FBF2DC;
  --warn-border: rgba(176, 106, 12, 0.22);
  --warn-text: #6A4307;

  /* Brand & Celestial Horizon */
  --gold: #F4C75F;
  --gold-soft: rgba(244, 199, 95, 0.14);
  --gold-border: rgba(244, 199, 95, 0.34);
  --coral: #FF8A80;
  --horizon-top: #0D1831;
  --horizon-mid: #172A54;
  --horizon-bot: #1E3566;
  --horizon-text: #F6F8FC;
  --horizon-muted: rgba(246, 248, 252, 0.72);

  /* Daily Pigment (updated dynamically by sky.js updateAlmanacTheme) */
  --pig: var(--pig-l, #2A4E9E);
  --sun-glow: var(--sun-glow-l, rgba(128, 166, 238, 0.12));

  /* Dock Capsule (Centered Gargantua) */
  --dock-bg: rgba(18, 33, 63, 0.94);
  --dock-border: color-mix(in srgb, var(--pig) 32%, rgba(244, 199, 95, 0.26));
  --dock-active: #F4C75F;
  --dock-muted: rgba(246, 248, 252, 0.62);

  /* Category Icon HSL Base */
  --ci-s: 58%;
  --ci-bg: 93%;
  --ci-fg: 36%;
  --wc-l: 30%;

  /* Elevation */
  --shadow-xs: 0 1px 2px rgba(16, 22, 34, 0.04);
  --shadow-sm: 0 1px 2px rgba(16, 22, 34, 0.04), 0 6px 18px rgba(16, 22, 34, 0.05);
  --shadow-dock: 0 14px 32px rgba(10, 18, 36, 0.34);

  /* Radii */
  --radius-s: 10px;
  --radius-m: 14px;
  --radius-l: 18px;
  --radius-folio: 24px;
  --radius-pill: 999px;

  /* Spacing Scale (4px base) */
  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 20px;
  --sp-6: 24px;

  /* Motion & Easing */
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  --ease-pop: cubic-bezier(0.3, 1.35, 0.6, 1);
  --d-press: 140ms;
  --d-ui: 200ms;
  --d-sheet: 300ms;
  --d-fx: 460ms;

  /* Typography */
  --font: "Anuphan", "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, -apple-system, sans-serif;
  --font-mono: ui-monospace, "SF Mono", "IBM Plex Mono", monospace;
  color-scheme: light;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0B0D12;
    --surface: #12151C;
    --surface-2: #171B24;
    --ink: #E8ECF5;
    --ink-2: #B9C3D8;
    --on-ink: #0E121B;
    --text: #EDEFF4;
    --muted: #8D95A5;
    --line: #252B37;
    --rule: #1C212C;
    --border-card: rgba(255, 255, 255, 0.075);
    --red: #FF7B72;
    --red-soft: rgba(255, 123, 114, 0.14);
    --seg-exp: #C82838;
    --green: #4FD394;
    --green-soft: rgba(79, 211, 148, 0.14);
    --seg-inc: #0D7A4F;
    --amber: #E5A94C;
    --warn-bg: rgba(229, 169, 76, 0.14);
    --warn-border: rgba(229, 169, 76, 0.28);
    --warn-text: #F5D08A;
    --horizon-top: #060914;
    --horizon-mid: #0E1730;
    --horizon-bot: #152246;
    --pig: var(--pig-d, #6E95EB);
    --sun-glow: var(--sun-glow-d, rgba(130, 152, 240, 0.12));
    --dock-bg: rgba(15, 22, 42, 0.94);
    --dock-border: color-mix(in srgb, var(--pig) 38%, rgba(244, 199, 95, 0.28));
    --ci-s: 64%;
    --ci-bg: 20%;
    --ci-fg: 76%;
    --wc-l: 62%;
    --shadow-sm: 0 2px 12px rgba(0, 0, 0, 0.36);
    --shadow-dock: 0 16px 36px rgba(0, 0, 0, 0.62);
    color-scheme: dark;
  }
}
```

---

## 3. Typography Scale

| Role | Class / Selector | Size | Weight | Line Height | Tracking | Notes |
|---|---|---|---|---|---|---|
| Hero Dial Amount | `.dial-num` | `34px` (`clamp(30px, 8.5vw, 38px)`) | `700` | `1.08` | `-0.03em` | ต้องมี `.num` (`tabular-nums`) |
| Sheet Amount | `.sheet-amt-val` | `32px` | `700` | `1.1` | `-0.03em` | Ghost predicted = `opacity: 0.55` |
| View Title | `.v-title` | `20px` | `700` | `1.2` | `-0.02em` | ชื่อเดือน / หน้ากระเป๋า |
| Metric Value | `.metric-val` | `16px–18px` | `700` | `1.2` | `-0.02em` | ยอดสรุปใน Dual Tiles |
| Row Title | `.tx-title` | `14px` | `600` | `1.35` | `0` | ตัด `text-overflow: ellipsis` 1 บรรทัด |
| Section Heading | `.sec-h h2` | `13px` | `700` | `1.3` | `-0.01em` | สี `--ink` |
| Body / Sublabel | `.tx-sub`, `.hint` | `12px` | `400–500` | `1.45` | `0` | ห้ามเล็กกว่า `11.5px` |
| Metadata / Time | `.mono` | `11.5px` | `500–600` | `1.2` | `0` | ใช้ `--font-mono` สำหรับเวลา, `%`, `±WAPE` |

---

## 4. Anti-AI-Slop Rules (กฎเฉพาะโปรเจกต์ TT Money)

1. **ห้ามวางการ์ดขอบมนหน้าตาเหมือนกันทั้งหน้า:**
   - ส่วนบนของ Home คือ **Horizon Deck** (พื้นท้องฟ้าสีกรมท่าลึก ไม่มีกรอบการ์ด)
   - ส่วนเนื้อหาคือ **Folio Sheet** (`border-radius: 24px 24px 0 0` ซ้อนขึ้นบน Horizon `-12px`)
   - รายการธุรกรรมใช้ **เส้นแบ่งบาง 1px (`--rule`)** ภายในคอนเทนเนอร์เดียว ไม่ทำกล่องแยกทีละรายการ
2. **ห้ามใช้ Gradient สีม่วง/น้ำเงินแบบเทมเพลต AI:** ใช้เฉพาะโทน Navy Ink (`#0D1831` → `#1E3566`), Warm Paper (`#F1F2EE`), Gold (`#F4C75F`) และ `--pig` จาก `sky.js`
3. **ห้ามใช้ Emoji แทน UI Icon:** ไอคอนนำทาง, หมวดหมู่, กระเป๋า, ปุ่มค้นหา, ปุ่มลบ ต้องเป็น SVG stroke (`stroke-width: 1.85`) ทั้งหมด *(ข้อยกเว้นเดียวคือ `dayTag` และ `dayFly` จาก `days.js` ซึ่งเป็นลูกเล่นวันสำคัญเดิม)*
4. **ขนาดปุ่มสัมผัส ≥ 44×44px** ทุกจุดที่เป็น interactive target (รวมปุ่มไอคอนบน header, ปุ่มเลนส์, ปุ่ม Command Stamps, ปุ่ม Keypad)
5. **กฎ Animation & GPU Performance (จาก `emil-design-eng` & `animation-performance`):**
   - Animate เฉพาะ `transform`, `opacity`, `clip-path` เท่านั้น **ห้าม `transition: all`** และ **ห้าม `scale(0)`** (ใช้ `scale(0.94)` แทน)
   - ห้ามใส่ CSS animation ให้ element ย่อยใน `#sheet` เพราะ `renderSheet` วาดซ้ำ (ใช้เฉพาะ `.sheet.opening` หรือ WAAPI เฉพาะจุด)
   - ปุ่มกดทุกตัวมี `:active { transform: scale(0.96); }` และกั้น `:hover` ด้วย `@media (hover: hover) and (pointer: fine)`
   - แถบเลื่อนแนวนอนทุกตัวใน `#main` ต้องมี `position: relative; z-index: 1` เพื่อป้องกันเลเยอร์ Overlap (ตาม `tools/layer-check.js`)
   - ทุก animation ต้องปิดได้ด้วย `@media (prefers-reduced-motion: reduce)` และเช็ค `reduceMotion()` ใน JS

---

## 5. Layout Structure & Component Specifications (Option C)

### 5.1 Global Shell & Top Bar
- **Sky Background Layer (`.sky`)**: คงโครงสร้าง `.sky-base`, `.sky-dusk`, `.sky-fx` (ดาวตก), `.sky-tws`, `.sky-near`, และ `.sky-obj` (`o-home` ดวงจันทร์+กลุ่มดาว, `o-list` ระบบสุริยะ, `o-wallets` หลุมดำ) ไว้เหมือนเดิม เพื่อให้ `sky.js` ทำงานได้ 100%
- **Top Bar (`.top`)**: สูง `52px` + `env(safe-area-inset-top)`. เมื่ออยู่หน้า Home จะโปร่งกลืนกับ Horizon Deck (ตัวอักษรสี `--horizon-text`), เมื่ออยู่หน้า List/Wallets ใช้พื้น `--bg` ปกติ
  - ซ้าย: `TT Money` (15px bold) + `#sync` status dot/text
  - ขวา: ปุ่ม `#btn-eye` (ซ่อน/แสดงยอดเงิน `.masked`) + ปุ่ม `#btn-refresh`

### 5.2 View 1: ภาพรวม (`#v-home`) — Celestial Horizon + Folio Sheet
1. **Horizon Deck (`.sky-horizon`)** — พื้นหลังไล่สี `--horizon-top` → `--horizon-bot` พร้อม `.hero-sun` มุมขวาบน (แตะดวงอาทิตย์เพื่อปล่อยเปลวสุริยะ `solarFlare` + ลำแสง `sunMoonLink('up')` เชื่อมกับดวงจันทร์บนฟ้าได้เหมือนเดิม!)
   - **Top Row**:
     - ซ้าย: **Lens Switcher (`.lens-pills`)** 3 ปุ่ม: `งบวันนี้` | `คาดการณ์` | `ท้องฟ้า` (เก็บ state ใน `S.homeLens`)
     - ขวา: วันที่ + ป้าย `dayTag(now)` (แตะเพื่อเล่น `dayFly()` + toast เกร็ดวันนี้!)
   - **Lens 1 — `งบวันนี้` (Default):**
     - **Half-Arc Runway Gauge (SVG `viewBox="0 0 200 112"`)**: แถบโค้ง 180° แสดงสัดส่วน `%` งบที่เหลือวันนี้ สี `--gold` (สถานะปกติ), `--amber` (เหลือน้อย ≤20%), `--coral` (เกินงบ)
     - กลางโค้ง: ป้าย "วันนี้ใช้ได้อีก" + ตัวเลข `.dial-num` (`tw('dleft', ...)`) + บรรทัดย่อย `จ่ายแล้ว ฿X / ฿Y · อีก N วัน`
     - ถ้ามีบิลประจำรอจ่าย (`reserve > 0`): แสดงปุ่มชิปสีทอง `กันบิลประจำ N รายการ · ฿Z` แตะแล้วสลับไป Lens `คาดการณ์` ทันที!
   - **Lens 2 — `คาดการณ์` (`insight.js`):**
     - แสดงยอด "น่าจะเหลือสิ้นเดือน" (`tw('fcend', ...)`) + ป้ายความแม่น WAPE (`แม่น ±X%`)
     - 3-column mini-flow: `ใช้ได้ตอนนี้` | `บิลรอจ่าย` | `ใช้ทั่วไป ~฿X/วัน`
     - แถบ 7 วัน (`fc-week`: วันไหนมักใช้เยอะ) + รายการบิลประจำที่ยังไม่จ่าย (แตะเพื่อเปิดแผ่นจดกรอกให้ + ปุ่ม `×` "ไม่ใช่บิล")
   - **Lens 3 — `ท้องฟ้า` (`sky.js`):**
     - แผนภาพระบบสุริยะ `orrerySvg(helio)` + ข้างขึ้นข้างแรม + เวลาพระอาทิตย์ขึ้น/ตก + ดาวเคราะห์ที่เห็นคืนนี้ + กลุ่มดาว + กราฟน้ำขึ้นน้ำลง `tideSvg` + สีประจำวัน (`pigment`) + ปุ่ม **`✦ ดาวตก`** (`meteor()`)
2. **Folio Sheet (`.folio-sheet`)** — ยกขอบมนด้านบน `24px 24px 0 0` ซ้อนขึ้นมา `-12px`
   - **Notice Banner (Conditional):** แสดงเฉพาะเมื่อยังไม่ตั้งยอดตั้งต้น หรือมีรายการค้างใน `S.queue`
   - **4-Column Command Stamps (`.cmd-strip`):** ปุ่มจดเร็ว 4 อันดับแรกจาก `presetList()` แสดงไอคอนหมวด + ชื่อ + ยอด `฿X` (ถ้ามีมากกว่า 4 ตัว ให้เลื่อนแนวนอนได้พร้อม `z-index: 1`) แตะแล้วเปิด Entry Sheet กรอกให้ทันที
   - **Dual Summary Tiles (`.dual-tiles` 2 คอลัมน์):**
     - ซ้าย (**กระเป๋า**): ยอดใช้ได้ + ยอดเงินเก็บ (แตะไปหน้า `wallets`)
     - ขวา (**เดือนนี้**): ยอดจ่ายเดือนนี้ + ยอดรับเดือนนี้ (แตะกางแถบเสาหมวด `monthCard` เพื่อแตะกรองรายการล่าสุดด้วย `focusHomeCat`!)
   - **Recent Timeline (`.recent-tl`):** 6 รายการล่าสุดในคอนเทนเนอร์เส้นแบ่งบาง 1px แตะแถวเพื่อแก้ไข, รองรับไฮไลต์เชื่อมจากหมวดที่เลือก

### 5.3 View 2: รายการ (`#v-list`)
- **Month Header**: ชื่อเดือน + ปี + ปุ่ม `<` `>` เลื่อนเดือน (คง `moveMonth`)
- **Collapsible 24 Solar Terms Strip (`almanac-strip`)**: พับเป็น 1 บรรทัด แตะกางอ่านเกร็ดธรรมชาติได้เหมือนเดิม
- **Search Bar + Type Filter Chips**: ช่องค้นหา (`fillListResults()` วาดเฉพาะผลลัพธ์ ห้าม `render()` เพื่อไม่ให้คีย์บอร์ดหุบ) + รองรับ fuzzy Thai search (`gsMatch`) + ชิปสลับ `เฉพาะเดือนนี้` / `ย้อนหลัง 12 เดือน`
- **Daily Spending Sparkline (`dayBars`)**: แตะแท่งวันแล้วเลื่อนไป `#day-YYYY-MM-DD` พร้อม spring highlight
- **Day-Grouped Ledger**: หัววันแสดงวันที่ + ยอดจ่ายรวมวันนั้น, แถวรายการแตะแก้ไข + ปุ่มลบพร้อม Undo Toast

### 5.4 View 3: กระเป๋า (`#v-wallets`)
- **Spacetime Gravity Well (`gravWellCard`)**: คงแผนภาพกาลอวกาศยุบตัวตามมวลเงินของแต่ละกระเป๋าไว้ครบ (แตะชื่อกระเป๋าแล้วเลื่อนไปการ์ดนั้น + spring)
- **Wallet List (`.wallet-card`)**:
  - แถวหลัก: ไอคอนสีตามประเภท + ชื่อ + `% ของมวลรวม` + ยอดคงเหลือ + ป้าย `ยอดตรง` / `ต่าง ±฿X`
  - **Quick Reconcile Inline Row**: ปุ่ม `เทียบยอด` เปิดช่องกรอกยอดจริง 1 บรรทัดทันที (ไม่ต้องกางฟอร์มยาว) เมื่อเทียบตรง → เล่น `miniSparkle()` + `buzz([10, 30, 12])`
  - **Expand Details**: กางเพื่อแก้ยอดตั้งต้น / เปลี่ยนชื่อกระเป๋า พร้อมเอฟเฟกต์ `cardFlip()`
- **Tools Section**: `วันเริ่มใช้แอพ`, `เพิ่มกระเป๋าใหม่`, สวิตช์ทดลอง **`บิดพื้นหลังรอบหลุมดำ` (`bhWarp`)**, ปุ่มติดตั้ง PWA และ `ตั้งค่าการเชื่อมต่อ`

### 5.5 Centered Gargantua Bottom Dock (`.dock`)
- โครงสร้าง 4 ช่องในแคปซูลลอย `height: 58px; border-radius: 20px; background: var(--dock-bg)`:
  - ช่อง 1: `ภาพรวม` | ช่อง 2: `รายการ` | **ช่อง 3 (ตรงกลาง ยกสูง `-18px`): ปุ่มหลุมดำ Gargantua (`.fab`)** | ช่อง 4: `กระเป๋า`
- **คลื่นน้ำขึ้น-น้ำลง (`.dock-tide`)** คงไว้ด้านล่างแคปซูลตามระดับน้ำจริงจาก `sky.js`

### 5.6 Smart-First Entry Sheet (`#sheet`)
- **Header**: Segmented Control (`รายจ่าย` | `รายรับ` | `โอนย้าย`) + ปุ่มปิด `×`
- **Sticky Amount Bar**: แสดง `กระเป๋า · หมวด` + ยอดเงินใหญ่ `.sheet-amt-val` (รองรับยอดเดาสีจาง `~฿X`) + ปุ่มวันเวลา `when-pill` + กล่องแจ้งเตือน `#entry-err`
- **Scrollable Body**:
  1. **แอพเดาให้ (`guessRow`)**: ชิป Top-3 จาก `guess.js` + % ความแม่น + ปุ่ม "ไม่ใช่"
  2. **จดเร็ว (`presets`)** + ลิงก์ "จัดการ" (`renderPresetManager` ลากเรียงได้เหมือนเดิม)
  3. **หมวด (`cat-flow`)**: 8 หมวดหลัก + ดูเพิ่ม + หมวดใหม่
  4. **กระเป๋า (`walletChips`)**
  5. **โน้ต (`#note`)** + Auto-category (`noteToCategory`) + ชิปโน้ตเคยจด (`fillNoteSugs`) + ปุ่ม "เก็บเป็นปุ่มจดเร็ว"
  6. **ตัวเลือกเสริม (Progressive Disclosure)**: ปุ่มเดียว `+ ตัวเลือกเสริม` กาง หมวดย่อย / หารกับเพื่อน / เงินไม่พอ ดึงจากกระเป๋าอื่น
- **Fixed Bottom Keypad**: 4 คอลัมน์ (`1-9`, `00`, `0`, `.`, `⌫` และปุ่ม `บันทึก` สูง 3 แถว ไม่มีเงาฟุ้งเพื่อไม่ให้แยกเลเยอร์)

---

## 6. Delights Preservation Matrix (ตารางยืนยันลูกเล่นเดิมครบ 100%)

| ลูกเล่นเดิม (Delight) | โมดูลต้นทาง | ตำแหน่งใน Option C (v3) | ข้อกำหนด Performance |
|---|---|---|---|
| **พื้นฟ้าดาว 2 ชั้น + Dusk + ของประจำหน้า** | `sky.js`, `css/sky.css` | ฉากหลังทั้ง 3 หน้า (`o-home`, `o-list`, `o-wallets`) | `.sky-base` แยกเลเยอร์นิ่ง ไม่อยู่ร่วมกับ `.sky-fx` |
| **ดวงอาทิตย์ ↔ ดวงจันทร์ ลำแสงสะท้อน** | `js/motion.js` (`solarFlare`, `sunMoonLink`, `moonReflex`) | มุมขวาบนของ Horizon Deck (Home) + ดวงจันทร์บนฟ้า | WAAPI `transform`/`opacity` ล้วน ลบ DOM หลังจบ |
| **ดาวตก + ฝนดาวตก + ปุ่มปล่อยดาวตก** | `sky.js` (`meteor`, `meteorWelcome`) | เปิดแอพ / เปลี่ยนหน้า / ปุ่มใน Lens `ท้องฟ้า` | สร้างทีละดวงด้วย WAAPI แล้วลบ |
| **วันนี้วันอะไร + ตัวประจำวันบินผ่าน** | `days.js` (`dayTag`, `dayFly`, `dayFlyWelcome`) | ป้ายมุมขวาบนของ Horizon Deck แตะแล้วบิน + toast | `.day-fx` ซ่อนเมื่อแผ่นจดเปิด |
| **ธีมเทศกาล/ฤดูกาลของแผ่นจด + ของร่วง** | `days.js` (`seasonApply`, `seasonFall`, `SZ_THEMES`) | `#sheet[data-season]` และ `.season-fx` | คงพื้นโปร่ง 99.5% ใน `.sheet[data-season].uncover` |
| **หลุมดำ Gargantua: ดูดแท็บ + ดาว 9 ดวง + พ่นแท็บ** | `js/motion.js` (`swallowTabs`, `starBurst`, `spitTabs`) | ปุ่มหลุมดำตรงกลาง Dock (`.fab`) | อ่าน `offsetLeft/offsetTop` ห้าม `getBoundingClientRect` ระหว่าง anim |
| **บิดพื้นหลังรอบหลุมดำ (Experimental)** | `js/views/wallets.js` (`bhWarp`) | สวิตช์ในหน้ากระเป๋า (ปิดเป็นค่าเริ่มต้น) | ปิดเมื่อ `reduceMotion()` เป็น true |
| **เอฟเฟกต์ตอนบันทึก 3 แบบ (ผง / ฿ ดูด / หมุนวน)** | `js/motion.js` (`saveFx`) | เล่นตอนกด `บันทึก` บนแผ่นจด (`460ms`) | อ่านตำแหน่ง/ฟอนต์ก่อนสร้าง DOM ทุกครั้ง |
| **แผนภาพกาลอวกาศ + พลิกบัตร + ดาวฉลองยอดตรง** | `js/views/wallets.js` (`gravWellCard`, `cardFlip`, `miniSparkle`) | หน้ากระเป๋า | `gravWellCard` = SVG 0 เลเยอร์เพิ่ม |
| **ตัวเลขวิ่งขึ้นลง + วาบสี + ไฮไลต์หมวดเชื่อมรายการ** | `js/motion.js` (`tw`, `tween`, `flash`, `focusHomeCat`) | ทุกหน้า | แก้คลาสตรง ๆ ไม่วาดหน้าใหม่ |
