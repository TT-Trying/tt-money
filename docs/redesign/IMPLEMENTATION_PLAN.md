# TT Money v3 — Master Implementation Plan (Option C: Celestial Folio)

> **เอกสารส่งต่อสำหรับโมเดลผู้พัฒนา (Execution Blueprint)**  
> อ่านคู่กับ `docs/redesign/DESIGN_SYSTEM.md` และ `AGENTS.md` ทุกครั้งก่อนลงมือทำ  
> **หลักการสำคัญ:** Zero-build Vanilla JS/CSS (รันบน GitHub Pages โดยตรง), **ไม่เปลี่ยน API Contract ของ `backend/Code.gs`**, คงโมดูล `sky.js`, `days.js`, `insight.js`, `guess.js` ไว้เหมือนเดิม, และ **คงลูกเล่นเดิมทุกตัวไว้ครบ 100%**

---

## 1. New System Architecture

### 1.1 Folder & File Structure
แยกไฟล์ Monolith เดิม (`app.js` 4,016 บรรทัด และ `style.css` 2,107 บรรทัด) ออกเป็นโมดูลย่อยตามหน้าที่ เพื่อให้บำรุงรักษาง่ายและไม่กระทบกัน (ยังคงใช้ Classic `<script>` เรียงลำดับใน `index.html` เพื่อให้ `tools/build-demo.py` รวมเป็นไฟล์เดี่ยวได้โดยไม่ต้องมี bundler):

```text
tt-money/
├── index.html                  # [MODIFY] โครง HTML + Centered Gargantua Dock + โหลด css/* และ js/*
├── sw.js                       # [MODIFY] อัปเดต SHELL ให้รวม css/*, js/* + เพิ่ม CACHE -> 'ttm-v38'
├── sky.js                      # [KEEP] ดาราศาสตร์จริง (ไม่แก้ logic)
├── days.js                     # [KEEP] วันนี้วันอะไร + ธีมเทศกาลแผ่นจด (ไม่แก้ logic)
├── insight.js                  # [KEEP] บิลประจำ + คาดการณ์สิ้นเดือน WAPE (ไม่แก้ logic)
├── guess.js                    # [KEEP] ผู้ช่วยตอนจด Naive Bayes + Fuzzy search (ไม่แก้ logic)
├── css/
│   ├── tokens.css              # [CREATE] Color/Type/Spacing/Motion tokens (คง dark_pat format!)
│   ├── sky.css                 # [CREATE] ย้ายสไตล์ท้องฟ้า/ดวงจันทร์/ดาว/หลุมดำ/stars:begin..end จาก style.css
│   ├── layout.css              # [CREATE] Shell, Topbar, Horizon Deck, Folio Sheet, Centered Dock
│   ├── components.css          # [CREATE] Gauge, Command Stamps, Dual Tiles, Ledger rows, Gravity Well, Wallets
│   └── sheet.css               # [CREATE] Smart-First Entry Sheet, Keypad, Preset Manager, Seasonal overlays
├── js/
│   ├── store.js                # [CREATE] APP_VERSION='3.0.0', LS, S, DOM helper h(), formatters, derive/ops/viewSig
│   ├── api.js                  # [CREATE] api(), refresh(), loadList(), flushQueue(), ensureHistory(), savePresets
│   ├── icons.js                # [CREATE] UI_ICONS, ICONS, CAT_ICON_RULES, WALLET_LOOK, svgIcon(), catHue()
│   ├── motion.js               # [CREATE] reduceMotion(), buzz(), tw(), tween(), flash(), swallowTabs/spitTabs, starBurst, saveFx, solarFlare, sunMoonLink, cardFlip, miniSparkle
│   ├── views/
│   │   ├── home.js             # [CREATE] Option C Home: Horizon Deck (3 Lenses) + Folio Sheet + Command Stamps + Dual Tiles + Recent
│   │   ├── list.js             # [CREATE] List view: Month nav, Solar strip, Fuzzy search (fillListResults), dayBars, Day ledger
│   │   └── wallets.js          # [CREATE] Wallets view: gravWellCard, Inline Quick Reconcile, Expand details, bhWarp, Tools
│   ├── sheet.js                # [CREATE] Entry Sheet + Keypad + guessRow + whenPanel + noteToCategory + Preset Manager
│   └── main.js                 # [CREATE] Router go()/render(), Dock/FAB wiring, Pull-to-refresh, CloseWatcher, Setup view, SW register
├── app.js                      # [DELETE] หลังย้ายครบและผ่านการทดสอบทั้งหมดแล้ว (Task 12)
├── style.css                   # [DELETE] หลังย้ายครบและผ่านการทดสอบทั้งหมดแล้ว (Task 12)
└── tools/
    ├── build-demo.py           # [MODIFY] รวม css/* และ js/* ตามลำดับแทน style.css และ app.js
    └── make-sky.py             # [MODIFY] ชี้เป้าเขียน stars:begin..end ไปที่ css/sky.css
```

### 1.2 State Architecture (`js/store.js`)
คงโครงสร้าง Single Store `S` และ Optimistic UI (`S.ops`, `S.epoch`, `S.queue`) เดิมทั้งหมด เพื่อไม่ให้เกิดบั๊กเรื่องซิงค์ข้อมูลกับ Apps Script และเพิ่มเฉพาะ UI State ใหม่ของ Option C:

```js
/** @typedef {'home'|'list'|'wallets'|'setup'} ViewName */
/** @typedef {'budget'|'forecast'|'sky'} HomeLens */

// ฟิลด์ใหม่ใน S (ต้องรวมเข้า viewSig เพื่อไม่ให้ view cache ค้าง):
// S.homeLens: HomeLens          // ค่าเริ่มต้น 'budget' (เลนส์บน Horizon Deck)
// S.homeShowCats: boolean       // ค่าเริ่มต้น false (กาง/พับแถบเสาหมวดใน Folio Sheet)
// S.recWallet: string | null    // ชื่อกระเป๋าที่กำลังเปิดแถว Quick Reconcile
```

> **⚠️ Invariant ห้ามแก้:** บรรทัด `  cfg: LS.get('ttm_cfg', null),` ใน `js/store.js` ต้องเขียนตรงตัวทุกตัวอักษร (รวมช่องว่าง 2 ตัวหน้าบรรทัด) เพราะ `tools/build-demo.py` ใช้ `assert` บรรทัดนี้

### 1.3 Data / API Layer (`js/api.js`)
**ไม่เปลี่ยน API Contract ของ `backend/Code.gs`** — ทุก action คงรูปแบบเดิม 100%:
- `bootstrap` → `{ startDate, wallets, summary, recent, categories, subCategories, presets }`
- `listTransactions` (`{ months }` หรือ fallback `{ month }`) → `{ months: Record<string, { items, total }> }` หรือ `{ items }`
- `addTransactions` (`{ clientId, items }`), `updateTransaction` (`{ id, fields }`), `deleteTransaction` (`{ id }`), `restoreTransaction` (`{ id }`)
- `addWallet`, `setWalletOpening`, `setCounted`, `renameWallet`, `setStartDate`, `savePresets`

### 1.4 Component Hierarchy & Script Load Order
```text
index.html
 ├── sky.js → days.js → insight.js → guess.js   (Pure domain & astronomy — global scope เดิม)
 └── js/store.js → js/api.js → js/icons.js → js/motion.js
     → js/views/home.js → js/views/list.js → js/views/wallets.js
     → js/sheet.js → js/main.js
```

---

## 2. Atomic Tasks (ทำตามลำดับทีละข้อ ห้ามข้าม)

### Phase A — Foundation, Tokens & Tooling

- [x] **Task 1: สร้าง CSS Tokens และแยก Sky Styles (`css/tokens.css`, `css/sky.css`)**
  - **เป้าหมาย:** แยกตัวแปรสี/ฟอนต์/Motion ของ Option C และแยกสไตล์ท้องฟ้า/หลุมดำเดิมออกจาก `style.css` โดยไม่ทำลายลูกเล่นเดิมและ contract ของ `build-demo.py`
  - **ไฟล์:**
    - Create: `css/tokens.css`, `css/sky.css`
    - Modify: `tools/make-sky.py` (เปลี่ยน path เป้าหมายจาก `style.css` เป็น `css/sky.css`)
  - **Data Contract:**
    - `css/tokens.css` ต้องมีตัวแปรทั้งหมดตาม `docs/redesign/DESIGN_SYSTEM.md` ส่วนที่ 2 และคงรูปแบบ `@media (prefers-color-scheme: dark) {\n  :root {\n...\n  }\n}` ตรงตาม regex `dark_pat`
    - `css/sky.css` ต้องคงบล็อก `/* stars:begin */ ... /* stars:end */`, `.sky*`, `.moon*`, `.bhole*`, `.bh-*`, `.day-fx`, `.season-fx` และ `prefers-reduced-motion` จาก `style.css` เดิมครบทุกคลาส
  - **Acceptance Criteria & Verification:**
    - `python3 -c "import re; s=open('css/tokens.css').read(); assert re.search(r'@media \(prefers-color-scheme: dark\) \{\n  :root \{(.*?)\n  \}\n\}', s, re.S)"` ผ่านไม่ error
    - `python3 tools/make-sky.py` รันผ่านและอัปเดต `css/sky.css` ได้ถูกต้อง

- [x] **Task 2: สร้าง State Store, Optimistic Engine และ DOM Helpers (`js/store.js`)**
  - **เป้าหมาย:** แยก State `S`, `LS`, `h()`, formatters (`money`, `dayLabel`, `monthLabel`), Optimistic UI (`derive`, `deriveListFor`, `confirmOp`, `dropOp`, `pruneOps`, `addOpFromBatch`) และ view cache signatures (`oid`, `dataSig`, `viewSig`, `homeDataSig`) ออกจาก `app.js`
  - **ไฟล์:**
    - Create: `js/store.js`
  - **Data Contract:**
    - `APP_VERSION = '3.0.0'`
    - คงบรรทัด `  cfg: LS.get('ttm_cfg', null),` ใน object `S` เป๊ะ ๆ
    - เพิ่ม `homeLens: 'budget'`, `homeShowCats: false`, `recWallet: null` ใน `S`
    - `viewSig('home')` ต้องรวม `S.homeLens` และ `S.homeShowCats`; `viewSig('wallets')` ต้องรวม `S.recWallet`
  - **Acceptance Criteria & Verification:**
    - `node --check js/store.js` ผ่านไม่มี error

- [x] **Task 3: สร้าง API & Sync Queue Layer (`js/api.js`)**
  - **เป้าหมาย:** แยกการสื่อสารกับ `backend/Code.gs`, Offline Queue (`flushQueue`, `syncNow`), History prefetch (`ensureHistory`, `historyItems`, `insightData`), Search range (`loadSearchRange`) และ `savePresetList()` ออกจาก `app.js`
  - **ไฟล์:**
    - Create: `js/api.js`
  - **Data Contract:**
    - คงชื่อฟังก์ชันเดิมทุกตัว (`api`, `refresh`, `loadList`, `saveLists`, `syncNow`, `flushQueue`, `updateSync`, `ensureHistory`, `historyItems`, `insightData`, `loadSearchRange`, `savePresetList`) เพื่อไม่ให้ `demo-prelude.js` หรือโมดูลอื่นพัง
    - รองรับ fallback เมื่อ backend เก่าตอบ `unknown action` สำหรับ `savePresets` และ `listTransactions { months }`
  - **Acceptance Criteria & Verification:**
    - `node --check js/api.js` ผ่านไม่มี error

- [x] **Task 4: สร้าง Icon Registry & Motion/Delights Engine (`js/icons.js`, `js/motion.js`)**
  - **เป้าหมาย:** แยก SVG icons ทั้งหมดและลูกเล่นแอนิเมชันทั้งหมดออกจาก `app.js` โดยคุมกฎ GPU-only (`transform`/`opacity`/`clip-path`) และ `reduceMotion()`
  - **ไฟล์:**
    - Create: `js/icons.js`, `js/motion.js`
  - **Data Contract:**
    - `js/icons.js`: export/declare `UI_ICONS`, `ICONS`, `CAT_ICON_RULES`, `WALLET_LOOK`, `uiIcon(name, size)`, `svgIcon(key, size)`, `catIconKey(name)`, `catHue(name)`, `catInitial(name)`, `catPillIcon(name, key)`, `presetIcon(p)`
    - `js/motion.js`: declare `reduceMotion()`, `buzz(ms)`, `springEl()`, `tw(key, val, cls, count)`, `tween()`, `flash()`, `animateDynamic()`, `applyOrbitAngles()`, `moonReflex()`, `sunMoonLink(dir)`, `moonToSun()`, `solarFlare(hero, fromMoon)`, `swallowTabs()`, `spitTabs()`, `starBurst(cx, cy, dir)`, `saveFx(type)`, `cardFlip(sum)`, `miniSparkle(el)`
    - **ห้ามใช้ `transition: all` และต้องเช็ค `reduceMotion()` ก่อนทุก WAAPI call**
  - **Acceptance Criteria & Verification:**
    - `node --check js/icons.js && node --check js/motion.js` ผ่านไม่มี error

---

### Phase B — Option C Layout, Views & Smart-First Sheet

- [x] **Task 5: สร้าง Layout & Component Stylesheets (`css/layout.css`, `css/components.css`, `css/sheet.css`)**
  - **เป้าหมาย:** เขียน CSS ทั้งหมดของ Option C (Horizon Deck, Half-Arc Gauge, Folio Sheet, 4-Slot Command Stamps, Dual Summary Tiles, Centered Gargantua Dock, Inline Quick Reconcile, Smart-First Entry Sheet & Keypad)
  - **ไฟล์:**
    - Create: `css/layout.css`, `css/components.css`, `css/sheet.css`
  - **Data Contract:**
    - ทุก interactive button มี `min-height: 44px` หรือ touch area ≥ `44×44px`
    - แถบเลื่อนแนวนอนทุกตัว (`.cmd-strip`, `.chips.scroll`) มี `position: relative; z-index: 1`
    - ปุ่ม `.keypad .save` ไม่มี `box-shadow` ฟุ้ง
    - คง `.sheet[data-season].uncover` พื้นโปร่ง 99.5% สำหรับธีมเทศกาลใน `days.js`
    - ทุก hover state กั้นด้วย `@media (hover: hover) and (pointer: fine)`
    - ทุก animation กั้นด้วย `@media (prefers-reduced-motion: no-preference)`
  - **Acceptance Criteria & Verification:**
    - ตรวจด้วย `rg "transition:\s*all" css/` ต้องได้ผลลัพธ์ 0 บรรทัด
    - ตรวจด้วย `rg "scale\(0\)" css/` ต้องได้ผลลัพธ์ 0 บรรทัด

- [x] **Task 6: สร้างหน้าภาพรวม Option C (`js/views/home.js`)**
  - **เป้าหมาย:** Implement `#v-home` แบบ **Celestial Horizon + Folio Sheet** พร้อม 3 Lenses (`budget` | `forecast` | `sky`) และลูกเล่นครบทุกตัว
  - **ไฟล์:**
    - Create: `js/views/home.js`
  - **Data Contract:**
    - `renderHome()`: วาด 2 ส่วนหลักใน `#v-home`:
      1. `.sky-horizon`: ปุ่ม `.lens-pills` (`งบวันนี้` / `คาดการณ์` / `ท้องฟ้า`), วันที่ + `dayTag(now)` (แตะแล้ว `dayFly()` + `toast(d.note)`), `.hero-sun` (แตะแล้ว `solarFlare` + `sunMoonLink('up')`), และเนื้อหาตาม `S.homeLens`:
         - `budget`: Half-Arc Runway Gauge SVG (`dailyBudget(ws, avail)`), ตัวเลข `tw('dleft', ...)`, ชิปกันบิลประจำที่แตะแล้วสลับ `S.homeLens = 'forecast'`
         - `forecast`: `insightData(avail)` — ยอดคาดสิ้นเดือน `tw('fcend', ...)`, ป้าย WAPE, 3-column mini-flow, `fc-week` 7 วัน, รายการบิลประจำพร้อมแตะเปิดแผ่นจด (`openEntry`) และปุ่ม `×` (`setNotBill`) + ชิปคืนค่า `↺`
         - `sky`: `skyTonight(now)` — `orrerySvg`, ดวงจันทร์, ดวงอาทิตย์, ดาวเคราะห์, กลุ่มดาว, ฝนดาวตก, กราฟน้ำทะเล `tideSvg`, สีประจำวัน `pigment`, และปุ่ม **`✦ ดาวตก`** (`meteor()`)
      2. `.folio-sheet`: Notice banners (ถ้ามี) → `.cmd-strip` (4 ปุ่มจดเร็วจาก `presetList()`, แตะเปิด `openEntry(null, { preset, plain: true })`) → `.dual-tiles` (ซ้าย: กระเป๋าใช้ได้/เงินเก็บ แตะไป `go('wallets')`; ขวา: จ่าย/รับเดือนนี้ แตะสลับ `S.homeShowCats` กางเสาหมวด `monthCard` ที่เชื่อมไฮไลต์ `focusHomeCat`) → `recentSection(b.recent)`
  - **Acceptance Criteria & Verification:**
    - `node --check js/views/home.js` ผ่าน
    - สลับทั้ง 3 เลนส์ได้โดยไม่กระตุก และแตะปุ่มดาวตก/ป้ายวันสำคัญ/ดวงอาทิตย์ ทำงานครบ

- [x] **Task 7: สร้างหน้ารายการ (`js/views/list.js`)**
  - **เป้าหมาย:** Implement `#v-list` โดยคงฟีเจอร์ทั้งหมด (เลื่อนเดือน, แถบ 24 ฤดูย่อย `almanac-strip`, ค้นหาแบบไม่หุบคีย์บอร์ด + fuzzy Thai `gsMatch`, กรองประเภท, สวนก้านแสงรายวัน `dayBars`, แยกรายวัน + ปุ่มลบ + Undo)
  - **ไฟล์:**
    - Create: `js/views/list.js`
  - **Data Contract:**
    - `renderList()`, `fillListResults()`, `fillSearch(box, words)`, `dayBars(items, exp)`, `groupByDay(items)`, `txItem(t, opts)`, `delButton(t, li)`
    - **กฎเหล็ก:** `input` ของ `#search` ต้องเรียกเฉพาะ `fillListResults()` ห้ามเรียก `render()` ทั้งหน้า
  - **Acceptance Criteria & Verification:**
    - `node --check js/views/list.js` ผ่าน
    - พิมพ์ค้นหาภาษาไทยพิมพ์ผิด (เช่น `กาเฟ`, `กราบ`) เจอรายการใกล้เคียง และคีย์บอร์ด/โฟกัสไม่หลุด

- [x] **Task 8: สร้างหน้ากระเป๋า (`js/views/wallets.js`)**
  - **เป้าหมาย:** Implement `#v-wallets` โดยคง `gravWellCard` + `cardFlip` + `miniSparkle` + `bhWarp` และอัปเกรดการเทียบยอดเป็น **Inline Quick Reconcile 1 บรรทัด**
  - **ไฟล์:**
    - Create: `js/views/wallets.js`
  - **Data Contract:**
    - `renderWallets()`, `gravWellCard(ws, allTotal, savings)`
    - แต่ละการ์ดกระเป๋า (`.wallet-card`) มีปุ่ม `เทียบยอด` ที่ตั้ง `S.recWallet = w.name` เพื่อเปิดแถวกรอกยอดจริง + ปุ่ม `เทียบ` ทันที (ไม่ต้องกาง `<details>`) เมื่อเทียบแล้ว `Math.abs(val - w.balance) < 0.005` ให้เล่น `miniSparkle(diff)` + `buzz([10, 30, 12])`
    - กางรายละเอียดเพิ่มเติม (`.wallet-more`) เพื่อแก้ยอดตั้งต้นและเปลี่ยนชื่อกระเป๋า พร้อมเอฟเฟกต์ `cardFlip()`
    - คงเครื่องมือด้านล่าง: `วันเริ่มใช้แอพ`, `เพิ่มกระเป๋าใหม่`, สวิตช์ `บิดพื้นหลังรอบหลุมดำ` (`S.bhWarp`), ปุ่มติดตั้ง PWA และ `ตั้งค่าการเชื่อมต่อ`
  - **Acceptance Criteria & Verification:**
    - `node --check js/views/wallets.js` ผ่าน

- [x] **Task 9: สร้าง Smart-First Entry Sheet & Preset Manager (`js/sheet.js`)**
  - **เป้าหมาย:** แยกแผ่นจด, แป้นตัวเลข, ผู้ช่วยเดา (`guessRow`, `autoGuess`, `guessReact`, `noteToCategory`), ตัวเลือกวันเวลา (`whenPanel`), ตัวเลือกเสริมแบบ Progressive Disclosure (`+ ตัวเลือกเสริม`), หน้าจัดการปุ่มจดเร็ว (`renderPresetManager` + `pmDragStart`) และธีมเทศกาล (`seasonApply`, `seasonFall`, `seasonClear`)
  - **ไฟล์:**
    - Create: `js/sheet.js`
  - **Data Contract:**
    - `showSheet(opts)`, `closeSheet(opts)`, `openEntry(tx, opts)`, `renderSheet()`, `submitEntry()`, `deleteEntry()`, `keyPress(k)`, `updateAmount(mode, woke)`, `openPresetManager()`, `renderPresetManager()`
    - คง `f.catBy`/`f.noteBy` ownership logic และ `syncSheetCat(f)` เพื่อไม่วาดแผ่นจดใหม่ตอนพิมพ์โน้ต
    - คง `gsAmountCheck` เตือนยอดผิดปกติ ("ศูนย์เกินหรือเปล่า?") แบบ 2-tap confirm (`f.amtOk`)
    - รองรับ `saveFx(f.type)` ตอนกดบันทึก และ `swallowTabs`/`starBurst`/`spitTabs` เมื่อเปิดจากปุ่มหลุมดำ
  - **Acceptance Criteria & Verification:**
    - `node --check js/sheet.js` ผ่าน

---

### Phase C — Wiring, Shell, Service Worker & Verification

- [x] **Task 10: สร้าง Main Router & Centered Gargantua Shell (`js/main.js`, `index.html`)**
  - **เป้าหมาย:** เชื่อมทุกโมดูลใน `index.html` ปรับ Dock เป็นแคปซูล 4 ช่องที่มีหลุมดำ Gargantua อยู่ตรงกลาง และสร้าง `js/main.js` จัดการ Router (`go`, `render`), Pull-to-refresh, `CloseWatcher`/popstate, `renderSetup()`, polling และ SW registration
  - **ไฟล์:**
    - Create: `js/main.js`
    - Modify: `index.html`
  - **Data Contract:**
    - `index.html` ต้องโหลด `<link rel="stylesheet">` ของ `css/tokens.css`, `css/sky.css`, `css/layout.css`, `css/components.css`, `css/sheet.css` ตามลำดับ
    - `index.html` ต้องคง `<script src="sky.js">` เป็นสคริปต์แรก (contract ของ `tools/build-demo.py`) ตามด้วย `days.js`, `insight.js`, `guess.js`, และ `js/store.js` → `js/main.js`
    - `js/main.js` ต้องคงบล็อก `if ('serviceWorker' in navigator && location.protocol === 'https:') { ... }` รูปแบบเดิมเพื่อให้ `tools/build-demo.py` ลบออกตอนสร้าง demo ได้
    - `.dock` ใช้โครง 4 ช่อง: `ภาพรวม` | `รายการ` | `#btn-add.fab` (หลุมดำ Gargantua ตรงกลาง) | `กระเป๋า` พร้อม `.dock-tide`
  - **Acceptance Criteria & Verification:**
    - `node --check js/main.js` ผ่าน

- [x] **Task 11: อัปเดต Service Worker และ Demo Builder (`sw.js`, `tools/build-demo.py`)**
  - **เป้าหมาย:** ให้ระบบ Offline Cache และ `demo.html` รู้จักไฟล์ `css/*` และ `js/*` ชุดใหม่ทั้งหมด
  - **ไฟล์:**
    - Modify: `sw.js`, `tools/build-demo.py`
  - **Data Contract:**
    - `sw.js`: เปลี่ยน `CACHE = 'ttm-v38'`, อัปเดต `SHELL` ให้รวมไฟล์ `css/*` และ `js/*` ทุกตัว (เอา `style.css` และ `app.js` ออก), **ห้ามลบ `fresh()` (`cache: 'no-cache'`)**
    - `tools/build-demo.py`: รวม CSS จาก `('css/tokens.css', 'css/sky.css', 'css/layout.css', 'css/components.css', 'css/sheet.css')` และรวม JS จาก `('sky.js', 'days.js', 'insight.js', 'guess.js', 'js/store.js', 'js/api.js', 'js/icons.js', 'js/motion.js', 'js/views/home.js', 'js/views/list.js', 'js/views/wallets.js', 'js/sheet.js', 'js/main.js')`
  - **Acceptance Criteria & Verification:**
    - `python3 tools/build-demo.py && node --check sw.js` ผ่านและสร้าง `demo.html` ได้สำเร็จโดยไม่ติด assertion ใด ๆ

- [x] **Task 12: ลบไฟล์ Monolith เดิมและรัน Full Verification Suite**
  - **เป้าหมาย:** ลบ `app.js` และ `style.css` เดิมออก แล้วรันชุดทดสอบอัตโนมัติทั้งหมด + ตรวจ Visual/Perf/Layer บนมือถือ 390px ทั้ง Light & Dark mode
  - **ไฟล์:**
    - Delete: `app.js`, `style.css`
  - **Acceptance Criteria & Verification (ต้องผ่านครบทุกคำสั่ง):**
    1. **Syntax & Algorithm Tests:**
       ```bash
       python3 tools/build-demo.py
       node --check sw.js js/store.js js/api.js js/icons.js js/motion.js js/views/home.js js/views/list.js js/views/wallets.js js/sheet.js js/main.js
       node tools/insight-test.js
       node tools/guess-test.js
       ```
    2. **Performance & GPU Layer Budget:**
       ```bash
       node tools/perf-check.js "$PWD/demo.html" 4
       node tools/layer-check.js "$PWD/demo.html"
       ```
       *(ตรวจว่าไม่มี animation วิ่งบน layout properties และจำนวน/พื้นที่ GPU layers ไม่พุ่งเกินเดิม)*
    3. **Playwright Visual & Functional Audit (375×812 และ 390×844):**
       - ทดสอบ Light Mode, Dark Mode, และ `reduced_motion='reduce'`
       - ทดสอบ `demo.html`, `demo.html#heavy`, และ `demo.html#fresh`
       - ตรวจว่า **0 `pageerror`** และ **0 `console.error`**
       - ทดสอบ End-to-End Flow: สลับ 3 Lenses บน Home → แตะปุ่มหลุมดำกลาง Dock → กดปุ่มจดเร็ว/เดา → กดบันทึก (ดู `saveFx`) → ค้นหาในหน้ารายการ → เทียบยอดตรงในหน้ากระเป๋า (ดู `miniSparkle`) → ซ่อน/แสดงยอดเงิน (`#btn-eye`) → จำลองเน็ตหลุด (`#demo-off`) แล้วส่งคิวกลับ
