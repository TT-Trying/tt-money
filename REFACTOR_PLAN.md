# REFACTOR_PLAN.md — แผนปรับปรุงและแก้บั๊ค TT Money

> **เอกสารนี้จัดทำขึ้นสำหรับให้ AI โมเดลขนาดเล็ก (หรือผู้พัฒนา) ทำตามทีละข้อได้อย่างปลอดภัยโดยไม่ต้องเดาเอง**
>
> **กฎสำคัญที่ต้องทำตามทุกครั้ง (จาก `AGENTS.md`):**
> 1. ห้ามใส่ความลับ (token, Web App URL, Sheet ID) ลงในไฟล์ใดๆ ใน repo
> 2. ข้อความ UI ทุกจุดต้องเป็นภาษาไทย ภาษาพูดง่ายๆ
> 3. ห้ามเปลี่ยน API contract โดยไม่แก้ทั้ง `backend/Code.gs` และ `tools/demo-prelude.js` พร้อมกัน
> 4. ทุก animation ต้องปิดได้ด้วย `prefers-reduced-motion` (`reduceMotion()` ใน JS หรือ `@media (prefers-reduced-motion: no-preference)` ใน CSS)
> 5. เมื่อแก้ไฟล์ฝั่งหน้าแอพเสร็จในรอบการทำงาน ให้ทำ **Phase 6** (เพิ่ม `CACHE` ใน `sw.js`, เพิ่ม `APP_VERSION` ใน `app.js`, และรัน `python3 tools/build-demo.py`)

---

## Phase 1: Critical & High — ป้องกันข้อมูลหายและ Crash ฝั่งหน้าแอพ (`app.js`)

- [x] **Task 1.1: ป้องกันคิวออฟไลน์ลบทิ้งรายการเมื่อเจอ HTTP 429 / 408 / HTML error**
  - **Target:** `app.js` — `api()` (L126–129) และ `flushQueue()` (L308–332)
  - **Problem:** เมื่อ Apps Script คืน HTTP 429/408 หรือหน้า HTML error (ทำให้ `res.json()` throw โดย `offline = false`) `flushQueue()` จะลบทิ้งรายการใน `S.queue` และ `ttm_queue` ถาวร ทำให้ข้อมูลที่จดตอนออฟไลน์หาย
  - **Action:**
    1. ใน `api()` (L126–128) เปลี่ยนเงื่อนไข `offline` (retryable) ให้ครอบคลุม HTTP 408, 429, >=500 และ JSON parse error:
       ```js
       if (!res.ok) throw new ApiError(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (${res.status})`, res.status >= 500 || res.status === 429 || res.status === 408);
       let body;
       try { body = await res.json(); } catch (e) { throw new ApiError('อ่านคำตอบไม่ได้ — ลองใหม่อีกครั้ง', true); }
       ```
    2. ใน `flushQueue()` (L319–325) หาก `e.offline` หรือ error message เป็นเรื่อง auth (`unauthorized`) ให้ `break` โดย **ไม่** `S.queue.shift()` และ **ไม่** `dropOp(op)` เพื่อเก็บรายการไว้ส่งใหม่เมื่อพร้อม
  - **Verify:** ทดสอบใน `demo.html` หรือจำลอง `fetch` คืน HTTP 429 / HTML string ระหว่าง `flushQueue()` — ตรวจว่า `S.queue` และ `localStorage.getItem('ttm_queue')` ยังคงเก็บรายการไว้ครบ ไม่ถูก shift ออก

- [x] **Task 1.2: ป้องกัน `LS.get()` คืน `null` จนแอพพังตอนเปิด และจัดการ `QuotaExceededError` ใน `LS.set()`**
  - **Target:** `app.js` — `LS` object (L21–25), `S` init (L36, L64, L67)
  - **Problem:** หาก localStorage เก็บค่า `"null"` ไว้ `LS.get(k, d)` จะคืน `null` แทนค่า default `d` ทำให้ `Object.entries(null)` / `S.queue.forEach()` พังตอนเปิดแอพ และ `LS.set()` กลืน `QuotaExceededError` แม้จะเป็น `ttm_queue`
  - **Action:**
    1. แก้ `LS.get` (L22) ให้เช็ค `p == null`:
       ```js
       get(k, d) {
         try {
           const v = localStorage.getItem(k);
           if (!v) return d;
           const p = JSON.parse(v);
           return p == null ? d : p;
         } catch (e) { return d; }
       },
       ```
    2. แก้ `LS.set` (L23) ให้คืน boolean และเมื่อบันทึก key สำคัญ (`ttm_queue`, `ttm_cfg`) แล้วเต็ม ให้ลองลบแคชที่ไม่สำคัญ (`ttm_hist`, `ttm_lists`) แล้วบันทึกซ้ำ 1 ครั้ง:
       ```js
       set(k, v) {
         const raw = JSON.stringify(v);
         try { localStorage.setItem(k, raw); return true; } catch (e) {
           if (k === 'ttm_queue' || k === 'ttm_cfg') {
             try { localStorage.removeItem('ttm_hist'); localStorage.removeItem('ttm_lists'); localStorage.setItem(k, raw); return true; } catch (e2) {}
           }
           return false;
         }
       },
       ```
    3. ใน `S` init (L36, L64) ตรวจสอบ `Array.isArray`:
       ```js
       queue: Array.isArray(LS.get('ttm_queue', [])) ? LS.get('ttm_queue', []) : [],
       notBill: Array.isArray(LS.get('ttm_notbill', [])) ? LS.get('ttm_notbill', []) : [],
       ```
  - **Verify:** ใน DevTools Console รัน `localStorage.setItem('ttm_lists', 'null'); localStorage.setItem('ttm_queue', 'null');` แล้ว reload หน้าแอพ — แอพต้องเปิดได้ปกติโดยไม่มี `TypeError`

- [x] **Task 1.3: ล้างแคชและคิวเก่าทั้งหมดเมื่อเปลี่ยน URL Google Sheet ใน `renderSetup()`**
  - **Target:** `app.js` — `renderSetup()` (L621–628)
  - **Problem:** เมื่อผู้ใช้เปลี่ยน URL ไปเชื่อมต่อ Sheet อื่น โค้ดไม่ได้ล้าง `S.lists`, `S.hist`, `S.queue`, `S.ops`, `S.notBill`, `S.presetsLocal` ทำให้คิวออฟไลน์เก่าถูกยิงเข้า Sheet ใหม่และประวัติปนกัน
  - **Action:**
    1. ใน `renderSetup()` หลัง `const boot = await api('bootstrap');` สำเร็จ ให้เช็ค `if (prev && prev.url !== u)` แล้วล้าง state และ localStorage ของ Sheet เก่าทั้งหมดก่อน `render()` และ `flushQueue()`:
       ```js
       if (prev && prev.url !== u) {
         S.lists = {}; S.listErr = {}; S.hist = null; S.ops = []; S.queue = [];
         S.presetsLocal = null; S.notBill = []; S.viewKey = {}; S.lastKey = '';
         ['ttm_lists', 'ttm_hist', 'ttm_queue', 'ttm_notbill', 'ttm_catWallet'].forEach((k) => LS.del(k));
       }
       ```
  - **Verify:** จำลองเปลี่ยน URL ในหน้า Setup — ตรวจว่า `S.lists`, `S.hist`, `S.queue` และ key `ttm_*` ที่เกี่ยวข้องถูกล้างเป็นค่าว่างก่อนแสดงหน้า Home

- [x] **Task 1.4: แก้ Race Condition ใน `pruneOps()` / `loadList()` และไม่บันทึก list ที่ `dirty` ลง localStorage**
  - **Target:** `app.js` — `pruneOps()` (L211–221), `saveLists()` (L277–282), `loadList()` (L286–297)
  - **Problem:** หาก `loadList(m)` เริ่มก่อน op ใหม่แต่ตอบกลับหลัง `refresh()` เรียก `pruneOps()` ไปแล้ว รายการที่เพิ่งจดจะหายจากหน้ารายการ และ `saveLists()` อาจเซฟรายการ `tmp-` ที่ถูกอบลง `L.data` โดยไม่เก็บ flag `L.dirty`
  - **Action:**
    1. ใน `loadList()` (L290–292) หลังได้รับ `r` ให้เช็คว่า `ep < S.epoch` หรือไม่ ถ้าใช่ให้ตั้ง `dirty: true` เพื่อบังคับโหลดซ้ำรอบถัดไป:
       ```js
       const prev = S.lists[month];
       const same = prev && JSON.stringify(prev.data) === JSON.stringify(r);
       S.lists[month] = { data: same ? prev.data : r, epoch: ep, dirty: ep < S.epoch };
       ```
    2. ใน `saveLists()` (L277–282) ข้ามเดือนที่ `L.dirty` หรือมีรายการ `tmp-` ไม่ให้เซฟลง `ttm_lists`:
       ```js
       for (const m of Object.keys(S.lists).sort().reverse()) {
         const L = S.lists[m];
         if (!L || !L.data || L.dirty) continue;
         keep[m] = L.data;
         if (Object.keys(keep).length >= MAX_CACHED_LISTS) break;
       }
       ```
    3. ใน `pruneOps()` (L213) อย่าเพิ่งลบ op ออกจาก `S.ops` ถ้ายังมี `Object.keys(listLoading).length > 0` หรือ `rangeLoading` กำลังทำงานอยู่:
       ```js
       const busyList = Object.keys(listLoading).length > 0 || !!rangeLoading;
       if (!busyList && op.confirmed && op.confirmed <= S.serverEpoch) { ... }
       ```
  - **Verify:** เปิด `demo.html` สลับไปหน้ารายการ จดรายการใหม่ทันทีขณะที่เปลี่ยนเดือนไปมา — รายการใหม่ต้องไม่หายและไม่ค้าง `id` ขึ้นต้น `tmp-` หลัง reload

- [x] **Task 1.5: ใส่ `oid(o)` ใน `dataSig()` ป้องกัน `derive()` / `render()` ข้ามการอัปเดต**
  - **Target:** `app.js` — `dataSig()` (L542–546)
  - **Problem:** `dataSig()` ตรวจแค่ `o.kind` + `o.confirmed` + สถานะ pending/queued ไม่มีตัวตนของ object `o` ทำให้หาก op ถูกแทนที่ด้วย op ชนิดเดียวกัน `dataSig()` จะได้ค่าเดิมและไม่วาดหน้าใหม่
  - **Action:**
    1. แก้บรรทัด L543 ใน `dataSig()` โดยเติม `oid(o) + ':'` นำหน้า:
       ```js
       const ops = S.ops.map((o) => oid(o) + ':' + o.kind + (o.confirmed || 0) + (o.items || [o.after || o.tx]).map((t) => (t && t.pending ? 'p' : '') + (t && t.queued ? 'q' : '')).join('')).join(',');
       ```
  - **Verify:** ตรวจว่า `node -c app.js` ผ่าน และใน `demo.html` การเพิ่ม/แก้/ลบรายการอัปเดตตัวเลขหน้า Home และ List ทันทีทุกครั้ง

- [x] **Task 1.6: เพิ่ม Request Timeout (`AbortController`) ใน `api()` ป้องกัน Lock ค้าง**
  - **Target:** `app.js` — `api()` (L114–131)
  - **Problem:** `fetch()` ไม่มี timeout หากเน็ตมือถือค้าง `refreshP`, `flushing`, `listLoading`, `histLoading`, `rangeLoading` จะติดล็อคตลอดไปจนกว่าจะปิดเปิดแอพใหม่
  - **Action:**
    1. ใน `api()` สร้าง `AbortController` ตั้งเวลา 25,000 ms ส่ง `signal: ac.signal` เข้า `fetch()`, ล้าง timer ใน `finally`, และแปลง `AbortError` เป็น `new ApiError('เชื่อมต่อช้าเกินไป ลองใหม่อีกครั้ง', true)`:
       ```js
       const ac = new AbortController();
       const timer = setTimeout(() => ac.abort(), 25000);
       let res;
       try {
         res = await fetch(S.cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: S.cfg.token, action, args }), signal: ac.signal });
       } catch (e) {
         if (e && e.name === 'AbortError') throw new ApiError('เชื่อมต่อช้าเกินไป ลองใหม่อีกครั้ง', true);
         throw new ApiError('ไม่มีสัญญาณเน็ต', true);
       } finally { clearTimeout(timer); }
       ```
  - **Verify:** ตรวจ syntax ด้วย `node -c app.js` และทดสอบใน `demo.html` ว่าทุก API call ยังทำงานปกติ

---

## Phase 2: High — แก้บั๊ค UI, แผ่นจด, การลบ/เลิกทำ และ Touch Gestures (`app.js`, `style.css`)

- [x] **Task 2.1: แก้ `pmDragStart()` ไม่ให้แถวปุ่มจดเร็วค้างหลังลากกลับที่เดิม (`to === from`)**
  - **Target:** `app.js` — `pmDragStart()` (L3628, L3659–3673)
  - **Problem:** WAAPI drop animation ใช้ `fill: 'forwards'` โดยไม่ `cancel()` ใน `finish()` เมื่อปล่อยกลับช่องเดิม (`to === from`) DOM ไม่ถูกวาดใหม่ ทำให้ animation ค้างทับ `row.style.transform` และลากแถวนั้นไม่ได้อีกเลย
  - **Action:**
    1. ห่อ `handle.setPointerCapture(e.pointerId)` (L3628) ด้วย `try { handle.setPointerCapture(e.pointerId); } catch (_) {}`
    2. แทนที่บล็อก `row.animate(...)` (L3667–3672) โดยเก็บตัวแปร `anim`, ลบ `fill: 'forwards'` (หรือเรียก `anim.cancel()` ใน `finish()`), และผูกทั้ง `onfinish` และ `oncancel`:
       ```js
       let done = false;
       const endAnim = () => { if (done) return; done = true; finish(); };
       const anim = row.animate([
         { transform: row.style.transform || 'none' },
         { transform: `translate3d(0, ${target}px, 0) scale(.99)`, offset: 0.7 },
         { transform: `translate3d(0, ${target}px, 0) scale(1)` }
       ], { duration: 220, easing: 'cubic-bezier(.2, 0, 0, 1)' });
       anim.onfinish = anim.oncancel = endAnim;
       ```
  - **Verify:** เปิด `demo.html` → เข้าหน้าจัดการปุ่มจดเร็ว → ลากแถวหนึ่งขึ้นลงแล้วปล่อยกลับตำแหน่งเดิม → ลากแถวเดิมอีกครั้งต้องขยับตามนิ้วได้ปกติ

- [x] **Task 2.2: แก้ Race Condition ระหว่าง `closeSheet()` กับ `showSheet()`**
  - **Target:** `app.js` — `closeSheet()` (L2072–2125)
  - **Problem:** `closeSheet()` สั่ง `requestAnimationFrame(() => requestAnimationFrame(go2))` หาก `showSheet()` ถูกเรียกภายใน 2 เฟรม `S.closeWait` จะถูกตั้งเป็น `false` แต่ `go2()` ไม่ได้เช็ค จึงยังรันและสั่งปิดแผ่นจดที่เพิ่งเปิดใหม่ทันที
  - **Action:**
    1. ใน `closeSheet()` บรรทัดแรกของฟังก์ชัน `go2` ให้เพิ่ม guard:
       ```js
       const go2 = () => {
         if (!S.closeWait) return;
         S.closeWait = false;
         ...
       ```
  - **Verify:** ตรวจว่า `reopenWithError()` หรือการกดปิดแล้วเปิดแผ่นจดเร็วๆ ไม่ทำให้แผ่นจดเด้งปิดเอง

- [x] **Task 2.3: แก้ `deleteTx()` กรณีผู้ใช้กด "เลิกทำ" ระหว่าง `deleteTransaction` กำลัง fail**
  - **Target:** `app.js` — `deleteTx()` (L2456–2474)
  - **Problem:** หากผู้ใช้กด "เลิกทำ" ขณะ `deleteTransaction` ยังไม่เสร็จ แล้วฝั่ง server ลบไม่สำเร็จ (`done` คืน `false`) `dropOp(op)` จะคืนรายการเดิมแล้ว แต่โค้ดยังรัน `confirmOp(back)` ทำให้เกิดรายการซ้ำและขึ้น toast "กู้คืนแล้ว" แบบผิดๆ
  - **Action:**
    1. แก้ callback ของปุ่ม `'เลิกทำ'` (L2465–2471):
       ```js
       toast('ลบรายการแล้ว', { label: 'เลิกทำ', fn: async () => {
         const back = { kind: 'add', items: [{ ...tx, pending: true }], confirmed: 0 };
         S.ops.push(back); render();
         try {
           if (!(await done)) { dropOp(back); render(); return; }
           await api('restoreTransaction', { id });
           confirmOp(back); toast('กู้คืนแล้ว');
         } catch (e) { dropOp(back); render(); toast(e.message); }
         refresh(true);
       } });
       ```
  - **Verify:** ตรวจ logic ในโค้ด: เมื่อ `done` resolve เป็น `false` จะ `dropOp(back)` และ `return` โดยไม่เรียก `confirmOp(back)` และไม่ขึ้น toast "กู้คืนแล้ว"

- [x] **Task 2.4: แก้ `applyGuess()` + `guessRow()` ป้องกัน `f.wallet` กลายเป็น `undefined`**
  - **Target:** `app.js` — `applyGuess()` (L2779–2784) และ `guessRow()` (L2878–2882)
  - **Problem:** `guessRow()` ส่ง `patch = {}` เข้า `applyGuess(patch, g)` ทำให้ `f.wallet` ใน `applyGuess` เป็น `undefined` เมื่อ `g.wallet` ว่าง กระเป๋าที่เลือกไว้จะถูกเขียนทับเป็น `undefined`
  - **Action:**
    1. เปลี่ยน signature `applyGuess(target, g, cur)` (ให้เหมือน `applyPreset(target, p, f)`):
       ```js
       function applyGuess(target, g, cur) {
         const ref = cur || target;
         target.category = g.category; target.catBy = 'guess';
         target.note = g.note || ''; target.noteBy = g.note ? 'guess' : null;
         if (!ref.walletTouched) target.wallet = g.wallet && walletNames().includes(g.wallet) ? g.wallet : walletForCategory(g.category, ref.wallet);
         target.amountGuess = g.amount > 0 ? Math.round(g.amount) : 0;
         target.amtOk = false;
       }
       ```
    2. ใน `guessRow()` (L2879) เปลี่ยนเป็น `applyGuess(patch, g, f);`
  - **Verify:** เปิด `demo.html` → เปิดแผ่นจด → แตะชิปคำเดาที่ไม่มี `wallet` → ตรวจว่ากระเป๋ายังคงมีค่าเดิมและกดบันทึกได้โดยไม่ติด error "เลือกกระเป๋าก่อน"

- [x] **Task 2.5: แก้ `openWithBurst()` เช็ค `!S.boot` ก่อนดูด `#tabs` และ `armSheetClose()`**
  - **Target:** `app.js` — `openWithBurst()` (L3807–3810)
  - **Problem:** หากกดปุ่ม `+` ตอน `S.boot` ยังโหลดไม่เสร็จ `swallowTabs()` จะดูดแถบแท็บล่างหายไปและ `armSheetClose()` จะค้างไว้ แต่ `openEntry()` return ออกไปก่อน ทำให้แถบแท็บหายถาวร
  - **Action:**
    1. แก้บรรทัด L3808 ใน `openWithBurst()` จาก `if (bursting || sheetOpen()) return;` เป็น:
       ```js
       if (!S.boot || bursting || sheetOpen()) return;
       ```
  - **Verify:** ตรวจโค้ดบรรทัด L3808 ว่ามี `!S.boot` ก่อน `armSheetClose()` และ `swallowTabs()`

- [x] **Task 2.6: เพิ่ม `touchcancel` handler ให้ Touch Gesture Controllers ทั้ง 3 ตัว**
  - **Target:** `app.js` — `pullToRefresh` (L3143–3181), `sheetDragToClose` (L3184–3231), `swipeMonths` (L3234–3272)
  - **Problem:** เมื่อระบบมือถือขัดจังหวะ (สายเข้า/ดึงแถบแจ้งเตือน) จะยิง `touchcancel` แทน `touchend` ทำให้ `#ptr`, `#sheet`, `#main`, หรือ `#list-results` ค้างอยู่ในตำแหน่งกลางจอ
  - **Action:**
    1. ใน `pullToRefresh`: แยกฟังก์ชัน `resetPull()` (ยกเลิก rAF, ตั้ง `y0 = null`, `dist = 0`, ล้าง `ind.classList.remove('show')` และ `ind.style.transform = ''`) แล้วผูก `document.addEventListener('touchcancel', resetPull, { passive: true });`
    2. ใน `sheetDragToClose`: แยกฟังก์ชัน `cancelDrag()` (ยกเลิก rAF, ตั้ง `y0 = null; dy = 0;`, ลบ `.dragging`, ล้าง inline styles บน `s` และ `main`, คืน `setCover(true)` ถ้า `sheetOpen()`) แล้วผูก `s.addEventListener('touchcancel', cancelDrag, { passive: true });`
    3. ใน `swipeMonths`: แยกฟังก์ชัน `cancelSwipe()` (ยกเลิก rAF, ตั้ง `x0 = null; dx = 0;`, ล้าง `box.style.transition = ''; box.style.transform = '';`) แล้วผูก `v.addEventListener('touchcancel', cancelSwipe, { passive: true });`
  - **Verify:** ตรวจ syntax ด้วย `node -c app.js` และทดสอบลากปิดแผ่นจด / pull-to-refresh / ปัดเปลี่ยนเดือนใน `demo.html` ว่ายังลื่นปกติ

- [x] **Task 2.7: แก้สี Spinner `.btn.loading::after` ที่มองไม่เห็นบนปุ่มหลักทั้ง Light และ Dark Mode**
  - **Target:** `style.css` — `.btn.loading::after` (L851–855)
  - **Problem:** `.btn` ใช้พื้นหลัง `var(--cta-a)` ซึ่งมีสีเดียวกับ `var(--ink)` ทั้งใน light และ dark mode ทำให้ spinner ที่ใช้ `border-color: var(--ink)` กลืนไปกับปุ่ม
  - **Action:**
    1. แก้กฎ `.btn.loading::after` (L854) จาก `border: 2px solid currentColor; border-color: var(--ink); border-right-color: transparent;` เป็น:
       ```css
       .btn.loading::after {
         content: ''; position: absolute; width: 18px; height: 18px;
         border: 2px solid var(--on-cta); border-right-color: transparent;
         border-radius: 50%;
       }
       .btn.ghost.loading::after { border-color: var(--ink); border-right-color: transparent; }
       ```
  - **Verify:** เปิด `demo.html` ทั้ง light mode และ dark mode ใส่ class `loading` ให้ปุ่ม `.btn` และ `.btn.ghost` — ต้องเห็นวงหมุนสีตัดกับพื้นหลังชัดเจนทั้งสองโหมด

---

## Phase 3: Medium — แก้บั๊คตรรกะย่อยฝั่งหน้าแอพและโมดูล (`app.js`, `insight.js`, `guess.js`, `sky.js`, `days.js`, `style.css`)

- [x] **Task 3.1: แก้บั๊คย่อยในแผ่นจด (`reopenWithError`, `submitEntry`, `savePresetList`, `keydown`, `delButton`)**
  - **Target:** `app.js` — `reopenWithError` (L2227), `submitEntry` (L2396), `savePresetList` (L3438–3456), `keydown` (L3352–3361), `delButton` (L1410–1427)
  - **Problem:** รวม 5 บั๊คขอบเขตเล็กๆ: ไม่รีเซ็ต `S.sheetMode = 'entry'`, บันทึกข้ามเที่ยงคืนได้วันเมื่อวาน, เซฟปุ่มจดเร็วซ้อนกันชน, กด Enter บนปุ่มยิง `submitEntry()` ซ้ำ, กดลบซ้ำระหว่าง fade 200ms ยิง `deleteTx` ซ้ำ
  - **Action:**
    1. `reopenWithError()` (L2227): เพิ่ม `S.sheetMode = 'entry';` ก่อน `showSheet();`
    2. `submitEntry()` (L2396): เปลี่ยน `if (f.timeNow) f.dateTime = f.dateTime.slice(0, 11) + nowHM();` เป็น `if (f.timeNow) f.dateTime = nowLocal();`
    3. `savePresetList()` (L3438–3456): เปลี่ยน `S.presetsSaving` จาก boolean เป็นตัวนับตัวเลข (`S.presetsSaving = (S.presetsSaving || 0) + 1` และใน `finally`: `S.presetsSaving = Math.max(0, (S.presetsSaving || 1) - 1)`), และใน `catch` ย้อนค่าเฉพาะเมื่อ `if (S.presetsLocal === next) S.presetsLocal = prev;`
    4. `keydown` (L3352–3361):
       - เพิ่ม `if (e.ctrlKey || e.metaKey || e.altKey) return;` บนสุด
       - ใน `presets` mode เช็ค `if (e.key === 'Escape' && !S.closeWatcher) closeSheet({ burst: true });`
       - เปลี่ยน `else if (e.key === 'Enter') submitEntry();` เป็น `else if (e.key === 'Enter' && !(e.target && e.target.closest('button'))) submitEntry();`
    5. `delButton()` (L1410–1427): เพิ่มตัวแปร `let deleting = false;`, เมื่อคลิกครั้งที่ 2 เช็ค `if (deleting) return; deleting = true; b.disabled = true;`, และใน `setTimeout(..., 3000)` คืนค่า `b.setAttribute('aria-label', 'ลบรายการนี้');`
  - **Verify:** รัน `node -c app.js` และทดสอบใน `demo.html`: กดลบ 2 ครั้งรัวๆ, กด Tab ไปที่ปุ่มแล้วกด Enter, กด `Ctrl+1` (ต้องไม่พิมพ์เลข 1 ลงยอดเงิน)

- [x] **Task 3.2: แก้ `noteSuggestions`, `myShare`, `renameWallet` cache, `ensureHistory`/`loadSearchRange` fallback, และ null guards**
  - **Target:** `app.js` — `txIntoBoot` (L174), `tlItem` (L1351), `txItem` (L1396), `share` (L1431), `noteSuggestions` (L3466–3488), `renameWallet` (L1805–1812), `ensureHistory` (L1180–1182), `loadSearchRange` (L1622–1642), `monthCard` (L1059), `skyCard` (L792), `renderWallets` (L1880)
  - **Problem:** `noteSuggestions` นับรายการเดือนนี้ซ้ำ 2 เท่าและติดรายการที่ลบไปแล้ว; `myShare: null` แสดงผิดเป็น 0; เปลี่ยนชื่อกระเป๋าไม่ล้างแคชรายการ; offline/401 ยิง fallback 12 requests; ขาด null guard ใน `monthCard`/`skyCard`; `startDisp` แสดง `"วันนี้ 2026"`
  - **Action:**
    1. `share(t)` (L1431): เปลี่ยนเป็น `const share = (t) => Number(t.myShare !== undefined && t.myShare !== null && t.myShare !== '' ? t.myShare : t.amount) || 0;` และใช้ `share(t)` ใน `txIntoBoot` (L174), `tlItem` (L1351: `share(t) !== Number(t.amount)`), `txItem` (L1396: `share(t) !== Number(t.amount)`), และ `openEntry` (L2134–2135: `tx.myShare != null && Number(tx.myShare) !== Number(tx.amount)`).
    2. `noteSuggestions()` (L3466–3488): เพิ่ม `const seen = new Set();` ใน `add(t)` เช็ค `if (t.id) { if (seen.has(t.id)) return; seen.add(t.id); }`, และดึงรายการแต่ละเดือนจาก `deriveListFor(m)` แทน `L.data.items`
    3. `renderWallets()` หลัง `renameWallet` สำเร็จ (L1810): ล้างแคชประวัติและทำเครื่องหมาย lists ว่า dirty:
       ```js
       for (const L of Object.values(S.lists)) if (L) L.dirty = true;
       S.hist = null; LS.del('ttm_hist');
       ```
    4. `ensureHistory()` (L1180–1182) และ `loadSearchRange()` (L1622–1642): ใน `catch (e)` ถ้า `e.offline` หรือ `/unauthorized/i.test(e.message)` ให้ `throw e` (ใน `ensureHistory`) / `return` (ใน `loadSearchRange`) โดยไม่วิ่งลงลูปยิงทีละ 12 เดือน
    5. `monthCard(sm)` (L1059): เพิ่ม `if (!sm || !sm.month) return null;` และใช้ `const cats = sm.expenseByCategory || [];`
    6. `skyCard()` (L792): เปลี่ยน `.th` เป็น `((t.planets.find((p) => p.key === k) || {}).th || k)`
    7. `renderWallets()` (L1880): เปลี่ยน `startDisp` ให้ไม่ต่อปีถ้าเป็น `'วันนี้'`/`'เมื่อวาน'`:
       ```js
       const startLbl = b.startDate ? dayLabel(b.startDate) : '';
       const startDisp = !b.startDate ? 'ยังไม่ตั้ง' : (startLbl === 'วันนี้' || startLbl === 'เมื่อวาน' ? startLbl : `${startLbl} ${b.startDate.slice(0, 4)}`);
       ```
  - **Verify:** รัน `node -c app.js` และทดสอบใน `demo.html` ทั้งหน้า Home, List, Wallets, และพิมพ์โน้ตในแผ่นจด

- [x] **Task 3.3: แก้ Edge Cases ใน `insight.js` และ `guess.js` (วันข้ามเดือน, modulo ติดลบ, ปี พ.ศ. overflow)**
  - **Target:** `insight.js` (L12, L118, L168) และ `guess.js` (L84, L90–91, L116, L154)
  - **Problem:** (1) `insDow` / `guess.js` ใช้ `(n + 4) % 7` ซึ่งติดลบหากปีก่อน 1970 (2) `insRecurring` clamp `dom <= 0` เป็นวันที่ 1 แทนการวนกลับวันที่ 28–30 (3) ใน `guess.js` ถ้ามีรายการปี พ.ศ. (เช่น `2569`) `Math.exp((e.day - M.day0) / 120)` จะ overflow เป็น `Infinity` ทำให้ `gsPredict` คืน `NaN` ทั้งหมด
  - **Action:**
    1. `insight.js` L12: เปลี่ยน `insDow` เป็น `const insDow = (n) => (((n + 4) % 7) + 7) % 7;`
    2. `insight.js` L118: วนค่า `dom` ที่หลุดช่วง 1..30 ก่อน clamp เข้า `dim`:
       ```js
       let rd = Math.round(dom);
       if (rd <= 0) rd += 30; else if (rd > 31) rd -= 30;
       const dueD = Math.max(1, Math.min(dim, rd));
       ```
    3. `insight.js` L168: ลบพารามิเตอร์ที่ไม่ใช้ `startDay` ออกจาก `insPredict(fit, fromDay, toDay)` และอัปเดตจุดเรียก 2 จุดใน `insight.js` (L201, L251)
    4. `guess.js` L84: เปลี่ยน `t.deleted` เป็น `(t.deleted === true || t.deleted === 'Y')` ให้ตรงกับ `insight.js`
    5. `guess.js` L90–91: ตรวจสอบ `hh < 24 && mm < 60` และใช้ `insDow(day)` แทน `(day + 4) % 7` และ `Math.min(11, Math.floor(minute / 120))`
    6. `guess.js` L97, L116, L154: ใช้ `M.dayRef = ex.length ? ex[ex.length - 1].day : 0` (วันล่าสุดเป็นฐาน) และจำกัดเลขชี้กำลังไม่ให้ overflow ด้วย `Math.exp(Math.max(-500, Math.min(500, (day - M.dayRef) / GS_TAU)))`
  - **Verify:** รัน `node tools/insight-test.js && node tools/guess-test.js` — ต้องผ่านทุกข้อ (16 + 17 ข้อ) และทดสอบเพิ่มเคสปี `2569-12-01` ใน node one-liner ว่า `gsPredict` ไม่คืน `NaN`

- [x] **Task 3.4: แก้บั๊คเวลา/โซนเวลา/แคช ใน `sky.js`**
  - **Target:** `sky.js` — `sunTimes()` (L105–117), `dayOfYear()` (L188), `updateAlmanacTheme()` (L331–348), `skyTonight()` (L351–378), `updateMoon()` (L384–396), `updateDusk()` (L409–417), `meteor()` (L434)
  - **Problem:** `skyTonight()` แคชด้วย `toDateString()` ทำให้ข้อมูลตอนตี 1 ค้างถึง 21:00; `sunTimes()` เพี้ยน ±1 วันเมื่ออยู่นอก UTC+7; `updateDusk`/`updateMoon` เทียบ string `"0.00"` กับ `"0"` ทำให้เขียน DOM ซ้ำทุกครั้ง; `updateAlmanacTheme` แคชรายชั่วโมงพลาดจุดเปลี่ยนแสงอาทิตย์; `meteor()` ขาด guard `!document.body.animate`
  - **Action:**
    1. `skyTonight()` (L353): เปลี่ยน memo key เป็น `const key = now.toDateString() + ':' + (now.getHours() < 6 ? now.getHours() : 'eve');`
    2. `sunTimes()` (L106–115): คำนวณ `n` จาก UTC noon ของวันตามพิกัด `loc.lon` (`const utcNoon = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12) - (loc.lon / 15) * 3600000;`) และ clamp ค่าใน `Math.acos(Math.max(-1, Math.min(1, cosH)))`
    3. `dayOfYear()` (L188): เปลี่ยน `Math.floor(...)` เป็น `Math.round(...)`
    4. `updateAlmanacTheme()` (L333): เปลี่ยน key เป็นทุก 15 นาที `const key = String(Math.floor(now.getTime() / 900000));`
    5. `updateMoon()` (L392–395) และ `updateDusk()` (L413–415): แปลงค่าเป็น `String(Number(op))` ก่อนเทียบ `el.style.opacity` และเทียบ `Number(op) > 0`
    6. `meteor()` (L434): เพิ่ม `|| !document.body.animate` ในเงื่อนไข return
  - **Verify:** รัน node script โหลด `sky.js` ภายใต้ `TZ=America/Los_Angeles` และ `TZ=Asia/Bangkok` เช็คว่า `sunTimes(new Date('2026-06-21T05:00:00Z'))` ให้เวลาขึ้น/ตกวันเดียวกัน และ `skyTonight` ระหว่าง 01:00 กับ 21:00 คืนค่าต่างกัน

- [x] **Task 3.5: แก้บั๊คย่อยและมาตรฐานโค้ดใน `days.js`**
  - **Target:** `days.js` (L1, L116, L160–183, L307, L310–335, L374)
  - **Problem:** ขาด `'use strict'`, วัน Geminids `'12-14'` ไม่ตรงกับ `sky.js` (`12-13`), `seasonNow` เช็คเฉพาะ `m === 11` พลาดวันลอยกระทงที่ล้ำไป 1 ธ.ค., `seasonApply` ขาด null check, `tdPath` ช่วง Y กลับด้านบนจอเตี้ย, `seasonClear` พึ่ง `getAnimations`
  - **Action:**
    1. เพิ่ม `'use strict';` บรรทัดบนสุด (หลังคอมเมนต์หัวไฟล์)
    2. เปลี่ยน key `'12-14'` (L116) เป็น `'12-13'` ให้ตรงกับ `sky.js:127`
    3. ใน `tdPath()` (L160): เปลี่ยน `const bottom = Math.max(top + 80, H - 150);` และใน `tdRand(a, b)` (L148): คืน `const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.random() * (hi - lo);`
    4. ใน `seasonNow()` (L321): เปลี่ยน `if (m === 11)` เป็น `if (m === 10 || m === 11 || m === 12)`
    5. ใน `seasonApply(sheet)` (L328–335): เพิ่ม `if (!sheet) return null;` และในกรณี `!th` ให้ `delete sheet.dataset.decoL; delete sheet.dataset.decoR;`
    6. ใน `seasonClear()` (L374): เปลี่ยนเป็น `const L = document.querySelector('.sz-layer'); if (L) L.replaceChildren();`
  - **Verify:** รัน `node -c days.js` และเปิด `demo.html` ทดสอบเปิด/ปิดแผ่นจดและแตะป้ายวันประจำวัน

- [x] **Task 3.6: แก้ `prefers-reduced-motion` และ Selector Specificity ใน `style.css` และ `app.js`**
  - **Target:** `style.css` (L1027, L1051, L1055, L1176, L1648–1668, L1704, L1712) และ `app.js` (L3154)
  - **Problem:** กฎพื้นหลัง/ซ่อนฉากหลังแผ่นจดอยู่ใน `@media (prefers-reduced-motion: no-preference)` ทำให้พังเมื่อเปิด Reduce Motion; `.dock .fab` ทับ transition ของ `.fab`; มี 4 transitions อยู่นอก `no-preference`; `pullToRefresh` ยังหมุนไอคอนเมื่อ `reduceMotion()` เป็นจริง
  - **Action:**
    1. ใน `style.css` (L1648–1666): ย้ายกฎสถานะนิ่ง (`body::before`, `body.sheet-open::before`, `body.sheet-open.sheet-covered .sky, body.sheet-open.sheet-covered #main`, `body.sheet-open .top`, `body.sheet-open .dock`) ออกมานอก `@media (prefers-reduced-motion: no-preference)` โดยเหลือไว้เฉพาะ `transition:` ข้างใน media query
    2. ใน `style.css` (L1668, L1704, L1712): ลบ `.dock .fab` ออกจาก L1668 และลบ `.fab` ออกจาก L1704 เพื่อให้ L1712 (`.fab { transition: transform .32s var(--ease-spring), opacity .24s ease; }`) ทำงานจริง
    3. ใน `style.css`: ย้าย `transition:` จาก L1027 (`.dock-tide`), L1051 (`.tab`), L1055 (`.tab svg .ic-fill`), L1176 (`.seg.flood button`) เข้าไปไว้ใน `@media (prefers-reduced-motion: no-preference)`
    4. ใน `app.js` (L3154): เปลี่ยนเป็น `ind.style.transform = reduceMotion() ? \`translate3d(-50%, ${dist}px, 0)\` : \`translate3d(-50%, ${dist}px, 0) rotate(${dist * 3.5}deg)\`;`
  - **Verify:** เปิด `demo.html` พร้อมเปิด DevTools Rendering → `Emulate CSS media feature prefers-reduced-motion: reduce` → เปิดแผ่นจดต้องมีฉากหลังมืดและไม่มี animation หมุน/กระเด้ง

---

## Phase 4: High & Medium — แก้บั๊คและความปลอดภัยฝั่งหลังบ้านและเครื่องมือ (`backend/Code.gs`, `tools/*`)

- [x] **Task 4.1: แก้ `safeText_()` ชนกับ `ensureCategory_()` (หมวดหมู่ซ้ำ) และเพิ่ม `ensureCategory_()` ใน `updateTransaction_()`**
  - **Target:** `backend/Code.gs` — `safeText_()` (L281–285), `ensureCategory_()` (L484–491), `updateTransaction_()` (L502–520)
  - **Problem:** `safeText_()` เติมช่องว่างหน้า `=+\-@` แต่ `str_()` ตัดช่องว่างออก ทำให้ `ensureCategory_()` เทียบไม่ตรงและเพิ่มแถวหมวดหมู่ซ้ำทุกครั้ง; `updateTransaction_()` ลืมเรียก `ensureCategory_()` และใช้ `f.hasOwnProperty` โดยตรง
  - **Action:**
    1. ใน `safeText_()` (L281–285): ใช้เครื่องหมาย `'` (native literal escape ของ Google Sheets ซึ่ง `getValues()` จะตัดออกเองโดยไม่ทำให้ค่าเพี้ยน) แทนช่องว่าง `' '` หรือตัดช่องว่างเปรียบเทียบ:
       ```js
       function safeText_(v, max) {
         let s = str_(v);
         if (max && s.length > max) s = s.slice(0, max);
         if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
         return s;
       }
       ```
    2. ใน `ensureCategory_()` (L484–491): ตัด `'` นำหน้าตอนเปรียบเทียบ (`const clean = category.replace(/^'/, '');`) และแคชรายการหมวดหมู่ใน `memo_.cats` เพื่อลด N+1 Sheet reads เมื่อเพิ่มทีละหลายรายการใน `addTransactions_()`
    3. ใน `updateTransaction_()` (L502–520): เปลี่ยน `f.hasOwnProperty(k)` เป็น `Object.prototype.hasOwnProperty.call(f, k)` และเพิ่ม `ensureCategory_(n.type, n.category);` ก่อน `setValues`
  - **Verify:** ตรวจสอบโค้ดว่าส่ง category `"+ค่าไฟ"` 2 ครั้งไม่สร้างแถวซ้ำใน `Categories` และแก้รายการเป็นหมวดใหม่จะถูกเพิ่มใน `Categories`

- [x] **Task 4.2: แก้ `doPost()` ป้องกัน `null` JSON Crash และจัดการ Lock / Cache Flush ใน `finally`**
  - **Target:** `backend/Code.gs` — `doPost()` (L202–230)
  - **Problem:** ส่ง JSON `"null"` หรือ `"123"` ทำให้ `req.token` พังด้วย `TypeError`; และ `finally` เรียก `SpreadsheetApp.flush(); bumpRev_();` แม้จะขอ lock ไม่สำเร็จหรือ validation fail
  - **Action:**
    1. หลัง `req = JSON.parse(...)` (L206) เพิ่ม:
       ```js
       if (!req || typeof req !== 'object' || Array.isArray(req)) return out_({ ok: false, error: 'bad json' });
       ```
    2. เปลี่ยนการเทียบ token (L210) ให้เช็ค `typeof req.token === 'string'` ก่อนเทียบ
    3. ปรับ `try/catch/finally` (L218–230) ให้ติดตาม `let locked = false;`, เรียก `SpreadsheetApp.flush(); bumpRev_();` เฉพาะใน `try` หลัง `fn(args)` สำเร็จ, และใน `finally` ให้รีเซ็ต `memo_ = {};` เสมอ + `if (locked) lock.releaseLock();`
  - **Verify:** ตรวจ flow ทุกเส้นทาง (read, write สำเร็จ, write throw error, waitLock timeout) ว่าไม่ปล่อย lock ที่ไม่ได้ถือ และไม่ flush/bumpRev เมื่อ write ไม่สำเร็จ

- [x] **Task 4.3: แก้ `CacheService` 250-char key crash ใน `cached_()`**
  - **Target:** `backend/Code.gs` — `cached_()` (L180–191)
  - **Problem:** `listTransactions` สร้าง cache key จาก `JSON.stringify(a)` เมื่อขอ 21–24 เดือน (`MAX_MONTHS = 24`) key จะยาวเกิน 250 ตัวอักษร ทำให้ `cache.get(k)` throw error และไม่มี `try/catch`
  - **Action:**
    1. ใน `cached_(key, fn, ttl)` หาก `key.length > 200` ให้แฮชส่วน args ด้วย MD5:
       ```js
       if (key.length > 200) {
         const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, key, Utilities.Charset.UTF_8);
         key = 'r' + rev_() + ':h:' + digest.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
       }
       ```
    2. ห่อ `cache.get(key)` ด้วย `try { hit = cache.get(key); } catch (e) { hit = null; }`
  - **Verify:** ตรวจว่า `key` ความยาว 300 ตัวอักษรถูกย่อเหลือ < 60 ตัวอักษรและไม่ throw

- [x] **Task 4.4: แก้ `renameWallet_()`, `parseDateTime_()`, `addWallet_()`, `listTransactions_()`, และ Plain-text Format ใน `Code.gs`**
  - **Target:** `backend/Code.gs` — `setup()` (L38–41), `parseDateTime_()` (L287–292), `listTransactions_()` (L420, L439–440), `addWallet_()` (L548–550), `renameWallet_()` (L576–595), `savePresets_()` (L610)
  - **Problem:** `renameWallet_` ไม่แก้ชีต `Presets` และห้ามเปลี่ยนตัวพิมพ์เล็ก/ใหญ่; `parseDateTime_` ยอมรับ `"2026-02-31"`; `addWallet_` ไม่เช็ค `isFinite`/`round2_` และเรียก `setValue` 3 รอบ; `Presets`/`Categories` ไม่ได้ตั้ง format `'@'`; `limit`/`offset` รับค่าติดลบได้; `TYPES` ถูกประกาศซ้ำใน `savePresets_`
  - **Action:**
    1. `renameWallet_()`: แก้เงื่อนไขซ้ำเป็น `names.some(function (n) { return n !== from && n.toLowerCase() === to.toLowerCase(); })`, ข้าม `rng.setValues(vals)` ถ้า `changed === 0`, และเพิ่มลูปอัปเดตคอลัมน์ F (`Wallet`) ในชีต `Presets` เมื่อ `last >= 2`
    2. `parseDateTime_()`: ใส่ `$` ปิดท้าย regex, ตรวจ `hh <= 23 && mm <= 59`, และตรวจ `d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === day`
    3. `addWallet_()`: ตรวจ `isFinite(op) && Math.abs(op) < 1e10`, ใช้ `round2_(op)`, และรวม `setValue` 3 ครั้งเป็น `sh.getRange(r, 1, 1, 3).setValues([[name, type, round2_(op)]]);`
    4. `listTransactions_()`: ใช้ `Math.max(1, Math.min(Number(a.limit) || 100, 500))` และ `Math.max(0, Number(a.offset) || 0)`
    5. `setup()` / `ensureStructure_()`: ตั้ง `.setNumberFormat('@')` ให้คอลัมน์ข้อความใน `Presets` (A:D, F) และ `Categories` (A:B)
    6. `savePresets_()` (L610): ลบ `const TYPES = ...;` ที่ประกาศซ้ำ (ใช้ `TYPES` ระดับบนที่ L10 แทน)
  - **Verify:** ตรวจสอบทุกฟังก์ชันใน `backend/Code.gs` (หมายเหตุ: หลังแก้ `Code.gs` เจ้าของต้อง Deploy Apps Script ใหม่ตามกฎข้อ 3 ใน `AGENTS.md`)

- [x] **Task 4.5: แก้ `tools/build-demo.py` และ `tools/demo-prelude.js`**
  - **Target:** `tools/build-demo.py` (L10–16, L31, L34, L75, L79–95) และ `tools/demo-prelude.js` (L8–15, L116–126)
  - **Problem:** `build-demo.py` ตัดการลงทะเบียน `sw.js` ไม่สำเร็จ (regex เก่า), hardcode ฟอนต์/เวอร์ชันเก่า (`v2.6.0` / `IBM Plex Sans Thai`), ไม่ระบุ `encoding='utf-8'`; `demo-prelude.js` พังเมื่อ `updateTransaction` ไม่มี `dateTime`, `restoreTransaction` กู้ซ้ำได้, action แปลกปลอมคืน `{}` แทน error
  - **Action:**
    1. `tools/build-demo.py`:
       - ใช้ `with open(..., encoding='utf-8')` ทุกจุด
       - แทนที่ L31 ด้วย regex ตัดบล็อก `if ('serviceWorker' in navigator ...)` ทั้งหมด + เพิ่ม `assert` ว่าตัดออกจริง
       - อ่าน `APP_VERSION` จาก `app.js` ด้วย regex แทน hardcode `v2.6.0` และเปลี่ยนฟอนต์เป็น `Anuphan` + `lang="th"` ให้ตรงกับ `index.html`
    2. `tools/demo-prelude.js`:
       - L117 (`updateTransaction`): เปลี่ยนเป็น `Object.assign(t, a.fields, a.fields.dateTime ? { dateTime: a.fields.dateTime.replace('T', ' ') } : {}); return { updated: a.id };`
       - L119 (`restoreTransaction`): เพิ่ม `delete db.deleted[a.id];` หลัง `db.tx.push(...)`
       - `default` branch: คืน error `{ __err: 'unknown action' }` (แล้วให้ mock `fetch` คืน `{ ok: false, error: 'unknown action' }`) ให้ตรงกับ `Code.gs`
       - อัปเดต `renameWallet` ใน `demo-prelude.js` ให้อัปเดต `db.presets` ด้วย
  - **Verify:** รัน `python3 tools/build-demo.py` ต้องผ่านไม่มี error และตรวจว่าใน `demo.html` ไม่มีคำว่า `serviceWorker.register` เหลืออยู่

---

## Phase 5: Low — เก็บกวาด Dead Code, จัดระเบียบ & Performance (`app.js`, `style.css`, `tools/*`)

- [x] **Task 5.1: เก็บกวาด Dead Code และ Animation ซ้ำใน `app.js`**
  - **Target:** `app.js` — comment L8, `S` init (L30–66), `derive()` (L195), `tween()` (L367–383), `animateDynamic()` (L408–415), `go()`/`moveTabInk()` (L456–464, L515–522), `walletRail()` (L694, L1037), `renderList()`/`renderWallets()` `S.lastKey` (L1505, L1905), `cardFlip()` (L1943), `UI_ICONS.chevD` (L2558), `CAT_ICON_RULES` (L2629), `scrollChrome` (L3330), `pmDragStart` (L3650)
  - **Problem:** มีโค้ดที่ไม่ได้ใช้แล้ว (`[data-ring]`, `UI_ICONS.chevD`, `S.list` ใน `derive()`), animation ไอคอนแท็บเล่นซ้อนกัน 2 รอบ, `S.lastKey` ไม่อัปเดตเมื่อแก้ DOM เฉพาะจุด, DOM query ซ้ำใน rAF
  - **Action:**
    1. ลบ loop `[data-ring]` (L408–415), ลบ `chevD` จาก `UI_ICONS` (L2558), ลบ `ฟันทำ|` (L2629), ลบ `S.list = S.month ? deriveListFor(S.month) : null;` ใน `derive()` (L195), แก้ comment L8 เป็น `60 วิ`, ปรับ `walletRail(ws)` ตัดพารามิเตอร์ที่ไม่ได้ใช้
    2. ประกาศ property ของ `S` ที่เดิมสร้างทีหลัง (`viewKey: {}`, `derivedSig: ''`, `presetsLocal: null`, `presetsSaving: 0`, `q: ''`, `searchScope: 'month'`, `searchNear: 0`, `flipWallet: null`, `celebrateWallet: null`, `closeWatcher: null`, `ignorePop: false`) ไว้ใน object `S` (L30–66)
    3. ลบการเรียก `springEl` ซ้ำซ้อนใน `go()` (L456–464) หรือใน `moveTabInk()` (L515–522) ให้เหลือที่เดียว
    4. อัปเดต `S.lastKey = S.viewKey.list;` (L1505) และ `S.lastKey = S.viewKey.wallets;` (L1905)
    5. ใน `tween()` (L373) เพิ่ม `if (!el.isConnected) { el._tw = 0; return; }`; ใน `cardFlip()` (L1943) เปลี่ยนเป็น `a.onfinish = a.oncancel = () => sheen.remove();`
    6. แคช `const dock = $('.dock'), top = $('.top');` นอก rAF ใน `scrollChrome` (L3330) และแคช `const sr = scroller.getBoundingClientRect();` ครั้งเดียวตอนเริ่ม `pmDragStart` (L3650)
  - **Verify:** รัน `node -c app.js` และเปิด `demo.html` สลับแท็บทั้ง 3 หน้า + กรองรายการ + กดพับ/กางกระเป๋า — ทุกอย่างทำงานเหมือนเดิม

- [x] **Task 5.2: ลบ Dead CSS และลด GPU Layer / Paint Cost (`style.css`, `app.js`)**
  - **Target:** `style.css` (L55, L74, L87, L92, L96, L163, L468–469, L1623, L1671, L1689, L1692, L1700, L1707–1708, L1711, L1717–1718, L1722, L1811, L1837, L1864) และ `app.js` `saveFx` (L2273–2276)
  - **Problem:** มี CSS variables 6 ตัวและ selectors 8 ตัวที่ไม่ได้ใช้แล้ว; `#main` ติด `will-change: transform, opacity` ถาวรเปลืองแรมการ์ดจอ; `saveFx` แอนิเมต `clipPath` และบาง input แอนิเมต `box-shadow` (trigger repaint)
  - **Action:**
    1. ลบ CSS variables ที่ไม่ได้ใช้: `--dream-stream`, `--mint`, `--radius-s`, `--e-out`, `--d3`, `--star-far-o` และแก้ L1864 จาก `var(--tw, var(--t))` เป็น `var(--t)`
    2. ลบ Dead selectors: `.m-io`, `.m-io b, .m-io .pos`, `.sb-in`, `.ring-mid`, `.fab svg`, `.fab:active svg, .fab.is-pressed svg`, `.tab-ink::before`, `.bars .bar span`, `.daily .d-bar span`
    3. ย้าย `will-change: transform, opacity;` จาก `#main` (L1623) ไปใส่เฉพาะตอนกำลังเปิด/ปิดแผ่นจด (`body.sheet-anim #main, body.sheet-open #main { will-change: transform, opacity; }`)
    4. ลบ `box-shadow` ออกจากรายการ `transition` ที่ L1689, L1692, L1722
    5. ใน `app.js` `saveFx()` (L2273–2276): เปลี่ยน `clipPath` animation บน `flood` เป็น `transform: scaleX(...)` + `opacity` (composite-only)
  - **Verify:** รัน `node tools/layer-check.js demo.html` (ถ้ามี Playwright) และเช็คใน `demo.html` ทั้ง light/dark mode ที่ความกว้าง 390px ว่าการบันทึกและเปิด/ปิดแผ่นจดลื่นและหน้าตาเหมือนเดิม

- [x] **Task 5.3: เก็บกวาดสคริปต์ใน `tools/`**
  - **Target:** `tools/make-sky.py` (L68–74, L83–86), `tools/layer-check.js` (L5, L7–21), `tools/perf-check.js` (L6, L22–67)
  - **Problem:** `twinkle()` ไม่ได้ถูกเรียกใช้; `layer-check.js` hardcode path `/home/user/tt-money/demo.html`; `perf-check.js` ไม่รองรับ relative path และไม่ปิด browser ใน `finally`
  - **Action:**
    1. `tools/make-sky.py`: ลบฟังก์ชัน `twinkle()` ที่ไม่ใช้ และใช้ `with open(..., encoding='utf-8')`
    2. `tools/layer-check.js`: เปลี่ยน default path เป็น `path.resolve(__dirname, '..', 'demo.html')` และห่อด้วย `try { ... } finally { await b.close(); }`
    3. `tools/perf-check.js`: ใช้ `require('url').pathToFileURL(path.resolve(file)).href` แทน `'file://' + file`, ลบ `.demo-bar` ก่อนวัดเหมือน `layer-check.js`, และห่อด้วย `try { ... } finally { await b.close(); }`
  - **Verify:** รัน `python3 -m py_compile tools/make-sky.py tools/build-demo.py` และ `node -c tools/layer-check.js && node -c tools/perf-check.js`

---

## Phase 6: Verification & Release Checklist (ต้องทำหลังแก้โค้ดเสร็จ)

- [x] **Task 6.1: อัปเดตเวอร์ชัน Cache, สร้าง `demo.html` ใหม่, และรันชุดทดสอบทั้งหมด**
  - **Target:** `sw.js` (L3), `app.js` (L11), `demo.html`
  - **Problem:** ตามกฎ `AGENTS.md` ข้อ 1 หากแก้ไฟล์หน้าแอพแล้วไม่เพิ่มเลข `CACHE` และ `APP_VERSION` มือถือจะติดเวอร์ชันเก่า
  - **Action:**
    1. เพิ่มเลข `CACHE` ใน `sw.js` (เช่น `'ttm-v36'` → `'ttm-v37'`)
    2. เพิ่มเลข `APP_VERSION` ใน `app.js` (เช่น `'2.12.0'` → `'2.12.1'`)
    3. รัน `python3 tools/build-demo.py` เพื่อสร้าง `demo.html` ให้ตรงกับโค้ดล่าสุด
    4. รันคำสั่งทดสอบทั้งหมด
  - **Verify:**
    - `node tools/insight-test.js` ผ่าน 100%
    - `node tools/guess-test.js` ผ่าน 100%
    - `node -c app.js && node -c sky.js && node -c days.js && node -c insight.js && node -c guess.js && node -c sw.js` ผ่านทั้งหมด
    - เปิด `demo.html` ทดสอบทั้ง light และ dark mode ที่ความกว้าง ~390px
    - (หากแก้ Phase 4 `backend/Code.gs`) แจ้งเจ้าของให้ Deploy Google Apps Script เวอร์ชันใหม่

---

## Future Improvements (Backlog — ยังไม่ต้องทำในรอบนี้)

1. **แยกไฟล์ `app.js` (~3,950 บรรทัด) เป็นโมดูลย่อยแบบ No-Build:** แยกเป็น `sync.js` (API, Optimistic UI, Queue, Storage), `icons.js` (Icon registry), `sheet.js` (Entry sheet + Preset manager), `fx.js` (Black hole / animations) ตามแนวทางเดียวกับ `sky.js` / `days.js` / `insight.js` / `guess.js` เพื่อลดความซับซ้อนและเปิดทางให้เขียน Unit Test ฝั่ง Sync ได้
2. **เพิ่ม Unit Test สำหรับ Optimistic UI, `sky.js`/`days.js`, และ Mock Backend:** สร้าง `tools/sync-test.js`, `tools/sky-test.js`, และ `tools/backend-test.js` (จำลอง `SpreadsheetApp`/`CacheService`/`LockService`) เพื่อตรวจจับบั๊ค race condition, timezone, และ API contract อัตโนมัติ
3. **Encapsulate Global Scope ใน `sky.js` และ `days.js`:** ห่อ helper ภายในด้วย IIFE และ expose เฉพาะฟังก์ชันสาธารณะ เพื่อลดความเสี่ยงชื่อตัวแปรชนกันใน global scope (เช่น `setAttr`, `dayStart`, `RAD`)
4. **รวม State Machine ของแผ่นจดไว้จุดเดียว:** ปัจจุบันแผ่นจดมี flag/timer แยกกัน 9 ตัว (`sheetTimer`, `sheetOpenTimer`, `coverTimer`, `voidSparkTimer`, `S.closeWait`, `S.fxBusy`, `S.sheetMode`, `bursting`, `S.swallow`) ควรรวมเป็น state machine (`closed` → `opening` → `open` → `saving` → `closing`)
5. **แจ้งเตือนเมื่อ Timezone ของ Apps Script ไม่ตรงกับเครื่อง:** `bootstrap` ส่ง `timezone` กลับมาอยู่แล้ว สามารถเทียบกับ `Intl.DateTimeFormat().resolvedOptions().timeZone` เพื่อเตือนเพื่อนที่ติดตั้งเองหากลืมตั้ง Apps Script เป็น `Asia/Bangkok`
6. **ลดงาน `JSON.stringify` ทุก 60 วินาทีตอน Poll:** ให้ `bootstrap` / `listTransactions` ส่งเลข `rev` กลับมาด้วย จะได้เทียบแค่ `r.rev === S.serverRev` แทนการ `JSON.stringify` ทั้งก้อน
7. **เพิ่ม `clientId` Deduplication แบบถาวรขึ้นฝั่ง Backend:** ปัจจุบัน `Code.gs` เก็บ `clientId` ใน `CacheService` (6 ชม.) หาก cache ถูกไล่ออกก่อนเวลา คิวออฟไลน์ที่ส่งซ้ำอาจสร้างรายการซ้ำได้ ในอนาคตอาจเก็บ rolling list ใน `PropertiesService` หรือเพิ่มคอลัมน์ `ClientId`
8. **รวม `:root` และ `@media (prefers-color-scheme: dark)` ใน `style.css`:** ปัจจุบันกระจายอยู่หลายช่วง (L8, L115, L928, L1805, L1828) ควรรวมไว้ด้านบนให้ดูแลง่าย (ยกเว้นบล็อก `stars:begin`/`stars:end` ที่ generate โดย `make-sky.py`)
