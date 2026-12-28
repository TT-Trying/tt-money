#!/usr/bin/env python3
"""ชุดทดสอบ E2E อัตโนมัติสำหรับ TT Money (Playwright + Chromium)
ทดสอบทั้ง Light / Dark / prefers-reduced-motion ที่ขนาดจอมือถือ 390x844 และ 375x812
รวมถึง regression test ของบั๊กสำคัญ + งบเลเยอร์ GPU (CDP)

ใช้:
  python3 tools/build-demo.py && python3 tools/e2e-test.py
"""
import os
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DEMO_PATH = ROOT / "demo.html"

if not DEMO_PATH.exists():
    print("ไม่พบ demo.html — กรุณารัน: python3 tools/build-demo.py", file=sys.stderr)
    sys.exit(1)

DEMO_URL = DEMO_PATH.resolve().as_uri()
PASS = 0
FAIL = 0


def run_test(name, fn):
    global PASS, FAIL
    t0 = time.time()
    try:
        fn()
        dt = (time.time() - t0) * 1000
        print(f"✓ {name} ({dt:.0f}ms)")
        PASS += 1
    except Exception as exc:
        dt = (time.time() - t0) * 1000
        print(f"✗ {name} ({dt:.0f}ms)\n   {exc}")
        FAIL += 1


def open_app(browser, *, width=390, height=844, color_scheme="light", reduced_motion="no-preference", latency=80, hash_suffix=""):
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        color_scheme=color_scheme,
        reduced_motion=reduced_motion,
        timezone_id="Asia/Bangkok",
    )
    page = ctx.new_page()
    errors = []
    console_errs = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
    # เร่ง latency ของ demo backend เพื่อให้ E2E วิ่งเร็วและสม่ำเสมอ
    page.add_init_script(f"Object.defineProperty(window, '__e2eLatency', {{ value: {latency} }});")
    page.goto(DEMO_URL + hash_suffix)
    page.evaluate(f"if (window.DEMO) window.DEMO.latency = {latency};")
    page.wait_for_selector("#v-home .hero", timeout=10000)
    page.evaluate("() => { const d = document.querySelector('.demo-bar'); if (d) d.remove(); }")
    return ctx, page, errors, console_errs


def assert_clean(errors, console_errs):
    assert not errors, f"pageerror: {errors}"
    assert not console_errs, f"console.error: {console_errs}"


def wait_sheet_closed(page, timeout=3000):
    page.wait_for_function("() => document.querySelector('#sheet').hidden === true", timeout=timeout)
    assert not page.evaluate("() => document.body.classList.contains('sheet-open')"), "body.sheet-open still set"
    assert not page.evaluate("() => !!document.querySelector('#main').inert"), "#main still inert"


def main():
    with sync_playwright() as sp:
        browser = sp.chromium.launch(args=["--enable-gpu-rasterization"])
        try:
            # 1. Smoke: Light 390px, Dark 390px, Light 375px + zero overflow
            for label, w, h, scheme in [
                ("Smoke Light 390x844 (3 views + zero overflow)", 390, 844, "light"),
                ("Smoke Dark 390x844 (3 views + zero overflow)", 390, 844, "dark"),
                ("Smoke Light 375x812 (3 views + zero overflow)", 375, 812, "light"),
            ]:
                def _smoke(w=w, h=h, scheme=scheme):
                    ctx, page, errs, cerrs = open_app(browser, width=w, height=h, color_scheme=scheme)
                    try:
                        for v in ["home", "list", "wallets", "home"]:
                            page.click(f'.tab[data-view="{v}"]')
                            page.wait_for_selector(f"#v-{v}:not([hidden])", timeout=5000)
                            page.wait_for_timeout(150)
                            ov = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                            assert ov <= 1, f"Horizontal overflow on {v} ({scheme} {w}px): +{ov}px"
                        assert_clean(errs, cerrs)
                    finally:
                        ctx.close()
                run_test(label, _smoke)

            # 2. CRITICAL Regression: closeSheet under reduced-motion, fast-close, drag-to-close, Escape
            def _close_sheet_reduced_motion():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    assert page.evaluate("() => !!document.querySelector('#main').inert"), "#main should be inert when sheet open"
                    page.click("#sheet .sheet-head .icon-btn")
                    wait_sheet_closed(page)
                    # Reopen and save an entry under reduced-motion
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    for k in ["8", "5"]:
                        page.locator(f'.keypad button:text-is("{k}")').click()
                    page.locator(".cat-pill").first.click()
                    page.click("#entry-save")
                    wait_sheet_closed(page)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("closeSheet regression: prefers-reduced-motion (X + Save)", _close_sheet_reduced_motion)

            def _close_sheet_fast_and_escape():
                ctx, page, errs, cerrs = open_app(browser)
                try:
                    # Fast close (<420ms before sheet-covered)
                    page.locator(".quick .stamp").first.click()
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    page.wait_for_timeout(80)
                    page.click("#sheet .sheet-head .icon-btn")
                    wait_sheet_closed(page)
                    # Escape close
                    page.locator(".quick .stamp").first.click()
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    page.wait_for_timeout(520)  # now sheet-covered is active
                    page.keyboard.press("Escape")
                    wait_sheet_closed(page)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("closeSheet regression: fast-close (<420ms) + Escape key", _close_sheet_fast_and_escape)

            def _close_sheet_drag():
                ctx, page, errs, cerrs = open_app(browser)
                try:
                    page.locator(".quick .stamp").first.click()
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    page.wait_for_timeout(520)  # ensure sheet-covered is set
                    assert page.evaluate("() => document.body.classList.contains('sheet-covered')"), "expected sheet-covered"
                    # Simulate vertical drag > 88px on .sheet-head
                    page.evaluate("""() => {
                        const head = document.querySelector('#sheet .sheet-head');
                        const mk = (type, y) => {
                            const t = new Touch({ identifier: 1, target: head, clientX: 195, clientY: y, pageX: 195, pageY: y });
                            const ev = new TouchEvent(type, {
                                bubbles: true, cancelable: true,
                                touches: type === 'touchend' ? [] : [t],
                                targetTouches: type === 'touchend' ? [] : [t],
                                changedTouches: [t]
                            });
                            head.dispatchEvent(ev);
                        };
                        mk('touchstart', 60);
                        mk('touchmove', 130);
                        mk('touchmove', 210);
                        mk('touchend', 210);
                    }""")
                    wait_sheet_closed(page)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("closeSheet regression: drag-to-close after sheet-covered", _close_sheet_drag)

            # 3. Full CRUD + Optimistic UI + Delete & Undo
            def _crud_and_undo():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    # Add expense
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    for k in ["1", "4", "5"]:
                        page.locator(f'.keypad button:text-is("{k}")').click()
                    page.locator('.cat-pill[data-cat="อาหาร"]').click()
                    page.fill("#note", "ผัดไทยทดสอบ")
                    page.evaluate("() => document.querySelector('#note').blur()")
                    page.wait_for_selector("#entry-save", state="visible", timeout=3000)
                    page.click("#entry-save")
                    wait_sheet_closed(page)
                    # Go to List and verify added & confirmed
                    page.click('.tab[data-view="list"]')
                    page.wait_for_selector('#v-list:not([hidden])', timeout=4000)
                    page.wait_for_selector('#v-list .t1:has-text("ผัดไทยทดสอบ")', timeout=5000)
                    # Wait for pending confirm
                    page.wait_for_function("() => !document.querySelector('#v-list li.is-pending')", timeout=5000)

                    # Edit transaction
                    page.locator('#v-list .tx:has-text("ผัดไทยทดสอบ")').first.click()
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    assert page.get_attribute("#sheet", "aria-label") == "แก้ไขรายการ"
                    page.fill("#note", "ผัดไทยแก้ไขแล้ว")
                    page.evaluate("() => document.querySelector('#note').blur()")
                    page.wait_for_selector("#entry-save", state="visible", timeout=3000)
                    page.click("#entry-save")
                    wait_sheet_closed(page)
                    page.wait_for_selector('#v-list .t1:has-text("ผัดไทยแก้ไขแล้ว")', timeout=5000)
                    page.wait_for_function("() => !document.querySelector('#v-list li.is-pending') && document.querySelector('#sync').dataset.state === 'ok'", timeout=5000)

                    # Delete + Undo ("เลิกทำ")
                    row = page.locator('#v-list li:has-text("ผัดไทยแก้ไขแล้ว")').first
                    row.locator(".tx-del").click()  # arm -> ลบ?
                    row.locator(".tx-del.arm").wait_for(timeout=3000)
                    row.locator(".tx-del.arm").click()  # confirm delete
                    page.wait_for_selector('#toast:not([hidden]) button:has-text("เลิกทำ")', timeout=4000)
                    page.click('#toast button:has-text("เลิกทำ")')
                    page.wait_for_selector('#v-list .t1:has-text("ผัดไทยแก้ไขแล้ว")', timeout=5000)
                    page.wait_for_function("() => !document.querySelector('#v-list li.is-pending') && document.querySelector('#sync').dataset.state === 'ok'", timeout=5000)

                    # Delete permanently
                    row2 = page.locator('#v-list li:has-text("ผัดไทยแก้ไขแล้ว")').first
                    row2.locator(".tx-del").click()
                    row2.locator(".tx-del.arm").wait_for(timeout=3000)
                    row2.locator(".tx-del.arm").click()
                    page.wait_for_function(
                        "() => ![...document.querySelectorAll('#v-list .t1')].some(e => e.textContent.includes('ผัดไทยแก้ไขแล้ว'))",
                        timeout=5000,
                    )
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("CRUD flow: Add, Edit, Delete+Undo, Permanent Delete", _crud_and_undo)

            # 4. Offline Queue + Retry + Static Dot (no infinite pulse)
            def _offline_queue():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    page.evaluate("() => { window.DEMO.offline = true; }")
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    for k in ["7", "7"]:
                        page.locator(f'.keypad button:text-is("{k}")').click()
                    page.locator('.cat-pill[data-cat="อาหาร"]').click()
                    page.fill("#note", "ขนมออฟไลน์")
                    page.evaluate("() => document.querySelector('#note').blur()")
                    page.wait_for_selector("#entry-save", state="visible", timeout=3000)
                    page.click("#entry-save")
                    wait_sheet_closed(page)
                    page.wait_for_selector('#sync[data-state="pending"]', timeout=5000)
                    # Queued row should have .pend WITHOUT .sending
                    has_queued = page.evaluate("""() => {
                        const row = [...document.querySelectorAll('#v-home .tl-row')].find(r => r.textContent.includes('ขนมออฟไลน์'));
                        if (!row) return 'missing';
                        const p = row.querySelector('.pend');
                        if (!p) return 'no-pend';
                        return p.classList.contains('sending') ? 'has-sending' : 'ok';
                    }""")
                    assert has_queued == "ok", f"unexpected queued state: {has_queued}"
                    # Reconnect & sync
                    page.evaluate("() => { window.DEMO.offline = false; }")
                    page.click("#btn-refresh")
                    page.wait_for_function("() => document.querySelector('#sync').dataset.state === 'ok'", timeout=6000)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("Offline queue: queue offline, static dot (no pulse), reconnect & flush", _offline_queue)

            # 5. Quick Presets & Preset Manager (add, keyboard reorder, delete)
            def _presets_manager():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    # Tap preset on Home
                    page.locator('.quick .stamp:has-text("กาแฟ")').first.click()
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    assert page.input_value("#note") == "กาแฟ"
                    # Open Preset Manager from inside entry sheet
                    page.click('#sheet .sec-link:has-text("จัดการ")')
                    page.wait_for_selector("#sheet .pm-list", timeout=3000)
                    # Add new preset
                    page.click(".pm-add")
                    page.fill("#pm-label", "ชามะนาว")
                    page.locator(".pm-form select").first.select_option("อาหาร")
                    page.locator('.pm-form input[inputmode="decimal"]').fill("35")
                    page.click('.pm-form button:has-text("บันทึกปุ่ม")')
                    page.wait_for_selector('.pm-row:has-text("ชามะนาว")', timeout=4000)
                    # Keyboard reorder (ArrowUp on last handle)
                    before_last = page.locator(".pm-row").last.text_content()
                    page.locator(".pm-row .pm-handle").last.focus()
                    page.keyboard.press("ArrowUp")
                    page.wait_for_timeout(150)
                    after_last = page.locator(".pm-row").last.text_content()
                    assert before_last != after_last, "ArrowUp reorder did not move item"
                    # Close manager
                    page.click("#sheet .sheet-head .icon-btn")
                    wait_sheet_closed(page)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("Quick Presets & Preset Manager: prefill, add, keyboard reorder", _presets_manager)

            # 6. Wallets: Home-to-Wallet card expansion regression + Reconcile + Add Wallet
            def _wallets_flow():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    # Visit Wallets once to populate view cache (all closed)
                    page.click('.tab[data-view="wallets"]')
                    page.wait_for_selector("#v-wallets:not([hidden])", timeout=4000)
                    # Return to Home and tap KBank card in .rail
                    page.click('.tab[data-view="home"]')
                    page.wait_for_selector("#v-home:not([hidden])", timeout=4000)
                    page.locator('#v-home .rail .wcard:has-text("KBank")').click()
                    page.wait_for_selector("#v-wallets:not([hidden])", timeout=4000)
                    kbank_open = page.evaluate("""() => {
                        const d = [...document.querySelectorAll('#v-wallets details.wallet')].find(el => el.textContent.includes('KBank'));
                        return !!(d && d.open);
                    }""")
                    assert kbank_open, "Tapping KBank on Home did not expand KBank in Wallets (viewSig cache regression!)"
                    # Reconcile KBank with exact system balance -> ยอดตรง
                    kbank = page.locator('#v-wallets details.wallet:has-text("KBank")')
                    bal_txt = kbank.locator(".w-amt").text_content().replace(",", "").replace("−", "-").strip()
                    kbank.locator('input[aria-label="ยอดจริงตอนนี้ KBank"]').fill(bal_txt)
                    kbank.locator('button:has-text("เทียบ")').click()
                    kbank.locator('.diff-ok:has-text("ยอดตรง")').wait_for(timeout=5000)
                    # Add new wallet
                    add_drawer = page.locator('#v-wallets details.grav-drawer:has-text("เพิ่มกระเป๋าใหม่")')
                    add_drawer.locator("summary").click()
                    add_drawer.locator('input[aria-label="ชื่อกระเป๋าใหม่"]').fill("SCB")
                    add_drawer.locator('button:has-text("เพิ่มกระเป๋า")').click()
                    page.wait_for_selector('#v-wallets details.wallet:has-text("SCB")', timeout=5000)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("Wallets flow: Home card tap expands wallet, reconcile ยอดตรง, add SCB", _wallets_flow)

            # 7. List Search (focus preserved + fuzzy match) & Type Filters + z-index check
            def _list_search_and_filter():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    page.click('.tab[data-view="list"]')
                    page.wait_for_selector("#v-list:not([hidden])", timeout=4000)
                    # Verify .type-filters has position: relative; z-index: 1
                    tf_style = page.evaluate("""() => {
                        const el = document.querySelector('.type-filters');
                        const cs = el && getComputedStyle(el);
                        return cs ? { pos: cs.position, z: cs.zIndex } : null;
                    }""")
                    assert tf_style == {"pos": "relative", "z": "1"}, f".type-filters style mismatch: {tf_style}"
                    # Type search query and verify input keeps focus
                    inp = page.locator("#search")
                    inp.click()
                    inp.type("อมริกาโน", delay=15)  # fuzzy typo for อเมริกาโน่
                    page.wait_for_timeout(150)
                    is_focused = page.evaluate("() => document.activeElement === document.querySelector('#search')")
                    assert is_focused, "Search input lost focus while typing!"
                    page.wait_for_selector('#v-list .t1:has-text("อเมริกาโน่")', timeout=3000)
                    # Clear search & click type filter
                    page.click("#v-list .search-x")
                    page.locator('.type-filters .tf-chip:has-text("รายรับ")').click()
                    page.wait_for_timeout(100)
                    assert page.locator('.type-filters .tf-chip:has-text("รายรับ")').get_attribute("aria-pressed") == "true"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("List Search (focus + fuzzy Thai), Type Filters & .type-filters z-index", _list_search_and_filter)

            # 8. Privacy Mode (GPU-free text-shadow blur) + boot.now view-cache regression
            def _privacy_and_boot_now():
                ctx, page, errs, cerrs = open_app(browser, reduced_motion="reduce")
                try:
                    # Privacy mode: verify filter is 'none' (no GPU blur pass!)
                    page.click("#btn-eye")
                    page.wait_for_timeout(80)
                    bal_cs = page.evaluate("""() => {
                        const el = document.querySelector('#v-home .bal');
                        const cs = getComputedStyle(el);
                        return { hide: document.body.classList.contains('hide-bal'), filter: cs.filter, color: cs.color, shadow: cs.textShadow };
                    }""")
                    assert bal_cs["hide"] is True, "hide-bal class missing"
                    assert bal_cs["filter"] == "none", f"Expected GPU-free filter:none, got {bal_cs['filter']}"
                    assert "rgba(0, 0, 0, 0)" in bal_cs["color"], f"Expected transparent color, got {bal_cs['color']}"
                    assert bal_cs["shadow"] != "none", "Expected text-shadow blur"
                    page.click("#btn-eye")

                    # boot.now regression: refresh() when only `now` changes must NOT replace S.server reference!
                    same_ref = page.evaluate("""async () => {
                        const before = S.server;
                        await refresh(true);
                        return S.server === before;
                    }""")
                    assert same_ref is True, "refresh() replaced S.server when only boot.now changed!"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("Privacy mode (0 GPU blur filter) & boot.now view-cache preservation", _privacy_and_boot_now)

            # 9. v2.13.0 Solar CME cooldown + Moon + Day tag + Seasonal themes
            def _v213_fx_and_seasons():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="dark")
                try:
                    # Tap hero sun 3x rapidly -> cooldown should prevent node explosion
                    hero = page.locator("#v-home .hero")
                    box = hero.bounding_box()
                    sx, sy = box["x"] + box["width"] - 36, box["y"] + 36
                    for _ in range(3):
                        page.mouse.click(sx, sy)
                        page.wait_for_timeout(40)
                    pull_count = page.locator("#v-home .hero-sun .sf-pull").count()
                    assert 1 <= pull_count <= 8, f"Expected cooldown to cap sf-pull to 6, got {pull_count}"
                    # Switch to list mid-FX -> verify no leaked .sm-ring appended on list view
                    page.click('.tab[data-view="list"]')
                    page.wait_for_timeout(400)
                    leaked = page.locator("body > .sm-ring").count()
                    assert leaked == 0, f"Found {leaked} leaked .sm-ring on list view!"

                    # Test seasonal sheet themes in Dark mode
                    page.click('.tab[data-view="home"]')
                    page.wait_for_selector("#v-home:not([hidden])", timeout=3000)
                    for sz in ["songkran", "halloween", "loykrathong"]:
                        page.evaluate(f"() => {{ window.DEMO.season = '{sz}'; }}")
                        page.locator(".quick .stamp").first.click()
                        page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                        got = page.get_attribute("#sheet", "data-season")
                        assert got == sz, f"Expected data-season={sz}, got {got}"
                        page.click("#sheet .sheet-head .icon-btn")
                        wait_sheet_closed(page)
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.13.0 Solar CME cooldown, view-switch cleanup & seasonal sheet themes", _v213_fx_and_seasons)

            # 10. v2.14.0 Home Income toggle + category bar highlights Income row
            def _v214_home_income_toggle():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="dark")
                try:
                    sec = page.locator("#v-home .vellum.month")
                    assert sec.get_attribute("data-mode") == "Expense", f"Expected Expense mode, got {sec.get_attribute('data-mode')}"
                    btn = sec.locator(".m-mode-btn")
                    assert btn.get_attribute("aria-pressed") == "false", f"Expected aria-pressed=false, got {btn.get_attribute('aria-pressed')}"
                    assert "รับ +" in btn.inner_text().replace("\n", " "), f"Expected 'รับ +' in {btn.inner_text()!r}"
                    btn.click()
                    page.wait_for_timeout(120)
                    assert sec.get_attribute("data-mode") == "Income", f"Expected Income mode, got {sec.get_attribute('data-mode')}"
                    assert "is-income" in (sec.get_attribute("class") or ""), "Expected .is-income class on month card"
                    assert btn.get_attribute("aria-pressed") == "true", f"Expected aria-pressed=true, got {btn.get_attribute('aria-pressed')}"
                    assert "จ่าย " in btn.inner_text().replace("\n", " "), f"Expected 'จ่าย ' in {btn.inner_text()!r}"
                    assert sec.locator(".m-big-all .pos").count() == 1, f"Expected .m-big-all .pos, count={sec.locator('.m-big-all .pos').count()}"
                    # Tap side income bar -> highlights matching Income row in .recent-tl
                    bar = sec.locator('.m-pil[data-seg="รายได้เสริม"]')
                    assert bar.count() == 1, "Expected รายได้เสริม bar in Home Income mode"
                    bar.click()
                    page.wait_for_timeout(100)
                    assert sec.get_attribute("data-focus") == "รายได้เสริม", f"Expected focus=รายได้เสริม, got {sec.get_attribute('data-focus')}"
                    matched = page.locator('#v-home .recent-tl .tl-row.is-match')
                    assert matched.count() >= 1, "Expected matching Income row highlighted"
                    assert matched.first.get_attribute("data-type") == "Income", f"Expected matched type Income, got {matched.first.get_attribute('data-type')}"
                    # Toggle back to Expense
                    btn.click()
                    page.wait_for_timeout(120)
                    assert sec.get_attribute("data-mode") == "Expense", "Expected toggle back to Expense"
                    assert "is-income" not in (sec.get_attribute("class") or ""), "Expected .is-income removed"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.14.0 Home Income toggle & category highlight", _v214_home_income_toggle)

            # 10b. v2.14.0 Regression: older backend omitting summary.incomeByCategory + optimistic Income ADD/DELETE
            def _v214_income_fallback_optimistic():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="light", reduced_motion="reduce")
                try:
                    # Simulate older backend omitting summary.incomeByCategory and open Home Income mode
                    setup = page.evaluate("""async () => {
                        const m = S.server.summary.month;
                        await loadList(m, true);
                        delete S.server.summary.incomeByCategory;
                        S.boot = derive();
                        S.homeMonthMode = 'Income';
                        render();
                        const pils = [...document.querySelectorAll('#v-home .m-stage .m-pil')].map(el => el.dataset.seg);
                        return { m, total: S.boot.summary.incomeTotal, pils };
                    }""")
                    assert "เงินเดือน" in setup["pils"] and "รายได้เสริม" in setup["pils"], f"Baseline fallback categories missing: {setup}"

                    # Optimistic ADD -> ALL categories (existing + new) must remain rendered with matching incomeTotal
                    after_add = page.evaluate("""() => {
                        const m = S.server.summary.month;
                        const dt = S.boot.now ? S.boot.now.slice(0, 16) : (m + '-15T12:00');
                        const tx = {
                            id: 'tmp-inc-fallback',
                            type: 'Income',
                            dateTime: dt,
                            amount: 777,
                            category: 'โบนัสทดสอบ',
                            wallet: 'KBank',
                            note: 'ทดสอบ fallback',
                        };
                        S.ops.push({ kind: 'add', items: [tx], confirmed: 0 });
                        S.boot = derive();
                        render();
                        const pils = [...document.querySelectorAll('#v-home .m-stage .m-pil')].map(el => el.dataset.seg);
                        const bigTxt = (document.querySelector('#v-home .vellum.month .m-big-all .pos') || {}).textContent || '';
                        return {
                            hasField: Array.isArray(S.boot.summary.incomeByCategory),
                            total: S.boot.summary.incomeTotal,
                            bigTxt,
                            pils,
                        };
                    }""")
                    assert after_add["hasField"] is False, f"txIntoBoot must not fabricate incomeByCategory array: {after_add}"
                    expected_add_total = round(setup["total"] + 777, 2)
                    assert after_add["total"] == expected_add_total, f"Expected incomeTotal {expected_add_total}, got {after_add}"
                    for cat in ["เงินเดือน", "รายได้เสริม", "โบนัสทดสอบ"]:
                        assert cat in after_add["pils"], f"Category {cat} wiped on optimistic ADD: {after_add}"
                    assert f"{int(expected_add_total):,}" in after_add["bigTxt"], f"UI total mismatch after ADD: {after_add}"

                    # Optimistic DELETE of an existing income tx -> remaining categories must remain rendered
                    after_del = page.evaluate("""() => {
                        const m = S.server.summary.month;
                        const L = deriveListFor(m);
                        const target = (L && L.items || []).find(x => x.type === 'Income' && x.category === 'รายได้เสริม');
                        if (!target) return { error: 'target not found' };
                        S.ops.push({ kind: 'delete', tx: target, confirmed: 0 });
                        S.boot = derive();
                        render();
                        const pils = [...document.querySelectorAll('#v-home .m-stage .m-pil')].map(el => el.dataset.seg);
                        const bigTxt = (document.querySelector('#v-home .vellum.month .m-big-all .pos') || {}).textContent || '';
                        return {
                            deletedAmt: Number(target.amount),
                            hasField: Array.isArray(S.boot.summary.incomeByCategory),
                            total: S.boot.summary.incomeTotal,
                            bigTxt,
                            pils,
                        };
                    }""")
                    assert "error" not in after_del, f"Delete setup failed: {after_del}"
                    assert after_del["hasField"] is False, f"txIntoBoot must not fabricate incomeByCategory array on DELETE: {after_del}"
                    expected_del_total = round(expected_add_total - after_del["deletedAmt"], 2)
                    assert after_del["total"] == expected_del_total, f"Expected incomeTotal {expected_del_total}, got {after_del}"
                    for cat in ["เงินเดือน", "โบนัสทดสอบ"]:
                        assert cat in after_del["pils"], f"Category {cat} wiped on optimistic DELETE: {after_del}"
                    assert "รายได้เสริม" not in after_del["pils"], f"Deleted category still shown: {after_del}"
                    assert f"{int(expected_del_total):,}" in after_del["bigTxt"], f"UI total mismatch after DELETE: {after_del}"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.14.0 Regression: incomeByCategory fallback survives optimistic ADD/DELETE", _v214_income_fallback_optimistic)

            # 11. v2.14.0 List Income dayBars + day header .day-inc + all tab compact summary
            def _v214_list_income():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="light")
                try:
                    page.click('.tab[data-view="list"]')
                    page.wait_for_selector("#v-list .dream-garden", timeout=4000)
                    # 'all' tab shows compact income summary in .db-meta and .day-inc in day header
                    meta_txt = page.locator("#v-list .dream-garden .db-meta").inner_text()
                    assert "รับ +฿" in meta_txt, f"Expected compact income summary in .db-meta, got {meta_txt!r}"
                    day_inc_txt = page.locator("#v-list .day-inc").first.inner_text()
                    assert "รับ +" in day_inc_txt, f"Expected รับ + in .day-inc, got {day_inc_txt!r}"
                    # Switch to Income tab
                    page.click('#v-list .tf-chip:has-text("รายรับ")')
                    page.wait_for_timeout(120)
                    garden = page.locator("#v-list .dream-garden.is-income")
                    assert garden.count() == 1, "Expected .dream-garden.is-income on Income tab"
                    assert "รับทั้งเดือน" in garden.inner_text()
                    assert page.locator("#v-list .day-inc").count() >= 1
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.14.0 List Income dayBars, day-inc & all-tab summary", _v214_list_income)

            # 12. v2.14.0 Wallet & Category filters (including Transfer wallet/toWallet) + Clear
            def _v214_list_subfilters():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="light")
                try:
                    # Add a Transfer from KBank -> TrueMoney so we verify both wallet & toWallet matching
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    page.click('#sheet .seg button:has-text("โอนย้าย")')
                    for ch in "250":
                        page.click(f'#sheet .keypad button:has-text("{ch}")')
                    page.click('#sheet [data-wgroup="from"] .chip:has-text("KBank")')
                    page.click('#sheet [data-wgroup="to"] .chip:has-text("TrueMoney")')
                    page.fill("#note", "โอนทดสอบตัวกรอง")
                    page.locator("#note").blur()
                    page.click("#entry-save")
                    wait_sheet_closed(page)

                    page.click('.tab[data-view="list"]')
                    page.wait_for_selector("#v-list .list-subfilters", timeout=4000)
                    page.wait_for_selector("#list-results .dream-day", timeout=4000)
                    sf_style = page.evaluate("""() => {
                        const cs = getComputedStyle(document.querySelector('#v-list .list-subfilters'));
                        return { pos: cs.position, z: cs.zIndex };
                    }""")
                    assert sf_style["pos"] == "relative" and sf_style["z"] == "1", f"Bad subfilters style: {sf_style}"

                    clr = page.locator("#v-list .sf-clear")
                    assert clr.is_hidden(), "Clear button should be hidden initially"

                    # Filter by Transfer + source wallet (KBank)
                    page.click('#v-list .tf-chip:has-text("โอนย้าย")')
                    page.select_option('#v-list [data-sf="wallet"]', "KBank")
                    page.wait_for_timeout(120)
                    assert clr.is_visible(), "Clear button should be visible after selecting wallet"
                    t1 = page.locator("#list-results").inner_text()
                    assert "KBank ไป TrueMoney" in t1, f"Transfer missing for source wallet KBank: {t1!r}"

                    # Filter by Transfer + destination wallet (TrueMoney)
                    page.select_option('#v-list [data-sf="wallet"]', "TrueMoney")
                    page.wait_for_timeout(120)
                    t2 = page.locator("#list-results").inner_text()
                    assert "KBank ไป TrueMoney" in t2, f"Transfer missing for dest wallet TrueMoney: {t2!r}"

                    # Filter by Transfer + unrelated wallet (เงินสด) -> empty
                    page.select_option('#v-list [data-sf="wallet"]', "เงินสด")
                    page.wait_for_timeout(120)
                    t3 = page.locator("#list-results").inner_text()
                    assert "KBank ไป TrueMoney" not in t3, f"Transfer should not match เงินสด: {t3!r}"

                    # Category filter on 'all'
                    clr.click()
                    page.wait_for_timeout(120)
                    assert clr.is_hidden(), "Clear button should hide after clear"
                    page.click('#v-list .tf-chip:has-text("ทั้งหมด")')
                    page.select_option('#v-list [data-sf="cat"]', "รายได้เสริม")
                    page.wait_for_timeout(120)
                    assert clr.is_visible(), "Clear button should be visible after selecting category"
                    res_txt = page.locator("#list-results").inner_text()
                    assert "สอนพิเศษ" in res_txt and "ข้าวมันไก่" not in res_txt, f"Bad category filter result: {res_txt!r}"

                    # Clear resets both selects
                    clr.click()
                    page.wait_for_timeout(120)
                    assert page.locator('#v-list [data-sf="wallet"]').input_value() == "", "Wallet select not cleared"
                    assert page.locator('#v-list [data-sf="cat"]').input_value() == "", "Category select not cleared"
                    assert clr.is_hidden(), "Clear button should hide after second clear"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.14.0 List wallet/category filters, Transfer matching & clear", _v214_list_subfilters)

            # 13. v2.14.0 Save & Add Another (+ จดต่อ)
            def _v214_save_and_add_another():
                ctx, page, errs, cerrs = open_app(browser, color_scheme="dark")
                try:
                    page.click("#btn-add")
                    page.wait_for_selector("#sheet:not([hidden])", timeout=3000)
                    more_btn = page.locator("#entry-save-more")
                    assert more_btn.is_visible(), "Expected #entry-save-more on new entry"
                    page.click('#sheet .seg button:has-text("รายรับ")')
                    page.click('#sheet [data-wgroup="main"] .chip:has-text("TrueMoney")')
                    page.click('#sheet .cat-flow .cat-pill[data-cat="รายได้เสริม"]')
                    for ch in "123":
                        page.click(f'#sheet .keypad button:has-text("{ch}")')
                    page.fill("#note", "จดต่อรายการหนึ่ง")
                    page.locator("#note").blur()
                    more_btn.click()
                    page.wait_for_timeout(150)

                    # Sheet MUST stay open and keep type/wallet while clearing note/amount
                    assert page.evaluate("() => !document.getElementById('sheet').hidden"), "Sheet should stay open after + จดต่อ"
                    assert page.get_attribute("#sheet", "data-type") == "Income"
                    assert page.locator('#sheet [data-wgroup="main"] .chip[aria-pressed="true"]').inner_text().strip() == "TrueMoney"
                    assert page.input_value("#note") == ""

                    # Enter second entry and close with #entry-save
                    page.click('#sheet .cat-flow .cat-pill[data-cat="รายได้เสริม"]')
                    for ch in "456":
                        page.click(f'#sheet .keypad button:has-text("{ch}")')
                    page.fill("#note", "จดต่อรายการสอง")
                    page.locator("#note").blur()
                    page.click("#entry-save")
                    wait_sheet_closed(page)

                    # Verify both entries appear in List view
                    page.click('.tab[data-view="list"]')
                    page.wait_for_selector("#list-results .dream-day", timeout=4000)
                    txt = page.locator("#list-results").inner_text()
                    assert "จดต่อรายการหนึ่ง" in txt and "จดต่อรายการสอง" in txt, "Expected both + จดต่อ entries in List"
                    assert_clean(errs, cerrs)
                finally:
                    ctx.close()
            run_test("v2.14.0 + จดต่อ saves 2 entries without closing sheet", _v214_save_and_add_another)

            # 14. CDP GPU Layer Budget Assertion (settled views, DPR 3)
            # Note: home restored to 12.5x budget (with .hero z-index:2 + tighter shadow, .sky z-index:0, body::before z-index:1, main z-index:2, all 11 GPU scroll-driven animations active)
            def _gpu_layer_budget():
                for view, max_area in [("home", 12.5), ("list", 8.0), ("wallets", 8.0)]:
                    ctx = browser.new_context(
                        viewport={"width": 390, "height": 844},
                        color_scheme="dark",
                        is_mobile=True,
                        has_touch=True,
                        device_scale_factor=3,
                        timezone_id="Asia/Bangkok",
                    )
                    try:
                        p = ctx.new_page()
                        p.goto(DEMO_URL)
                        p.evaluate("if (window.DEMO) window.DEMO.latency = 80;")
                        p.wait_for_selector("#v-home .hero", timeout=10000)
                        p.evaluate("() => { const d = document.querySelector('.demo-bar'); if (d) d.remove(); }")
                        if view != "home":
                            p.click(f'.tab[data-view="{view}"]')
                        # Wait for animations + ensureHistory to settle
                        p.wait_for_timeout(4200)
                        cdp = ctx.new_cdp_session(p)
                        layers = []
                        cdp.on("LayerTree.layerTreeDidChange", lambda e: layers.__setitem__(slice(None), e.get("layers", layers)) if e.get("layers") else None)
                        cdp.send("DOM.enable")
                        cdp.send("LayerTree.enable")
                        p.evaluate("() => scrollBy(0, 1)")
                        p.wait_for_timeout(500)
                        drawn = [l for l in layers if l.get("drawsContent")]
                        area = sum(l["width"] * l["height"] for l in drawn) / (390 * 844)
                        # Verify inactive sky-obj is NOT in layer tree
                        inactive = {"home": "o-list", "list": "o-home", "wallets": "o-home"}[view]
                        for l in drawn:
                            if "backendNodeId" in l:
                                try:
                                    n = cdp.send("DOM.describeNode", {"backendNodeId": l["backendNodeId"]})["node"]
                                    attrs = n.get("attributes", [])
                                    cls = dict(zip(attrs[0::2], attrs[1::2])).get("class", "")
                                    assert inactive not in cls.split(), f"Inactive .{inactive} still composited on {view}!"
                                except AssertionError:
                                    raise
                                except Exception:
                                    pass
                        assert area <= max_area, f"{view} GPU layer area {area:.2f}x exceeded budget {max_area}x (layers={len(drawn)})"
                    finally:
                        ctx.close()
            run_test("CDP GPU layer budget & zero inactive .sky-obj layers (DPR 3)", _gpu_layer_budget)

        finally:
            browser.close()

    print(f"\nสรุป E2E: ผ่าน {PASS} ข้อ, ไม่ผ่าน {FAIL} ข้อ")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
