"""Multitouch and pointercancel through the browser's touchscreen input path."""

import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from navigation import OBSERVE, URL

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel=os.getenv("CHROME_CHANNEL", "chrome"))
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2
    )
    page.add_init_script(OBSERVE)
    page.set_default_timeout(6500)
    page.set_default_navigation_timeout(25000)
    cdp = page.context.new_cdp_session(page)
    at = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:130]))

    def input_at(kind, *points):
        data = [{"id": i, "x": x, "y": y, "radiusX": 5, "radiusY": 5} for i, (x, y) in enumerate(points)]
        cdp.send("Input.dispatchTouchEvent", {"type": "touch" + kind, "touchPoints": data})

    def photo():
        return page.evaluate("window.photo")

    def tap(label):
        page.get_by_role("button", name=label, exact=True).tap()

    try:
        page.goto(URL)
        page.wait_for_selector(".move", timeout=18000)
        page.wait_for_timeout(1080)
        initial = photo()
        line = at(".stage canvas").get_attribute("aria-label")
        first_step = at(".step-counter strong").inner_text()
        input_at("Start", (151, 166), (229, 166))
        for k in range(1, 14):
            input_at("Move", (151 - k, 166 + k), (229 + 5 * k, 166 + k))
        input_at("End")
        page.wait_for_timeout(330)
        zoomed = photo()
        print("pinch with moving centre", initial, zoomed, flush=True)
        assert abs(zoomed[2] / initial[2] - 2) < 0.025
        assert (
            abs(zoomed[0] + 2 * (190 - initial[0]) - 216) < 2
            and abs(zoomed[1] + 2 * (166 - initial[1]) - 179) < 2
        )
        assert at(".stage canvas").get_attribute("aria-label") == line
        expect(at(".step-counter strong")).to_have_text(first_step)
        page.screenshot(path=OUT / "touch-zoom.png")
        input_at("Start", (180, 160))
        for k in range(1, 11):
            input_at("Move", (180 + 7 * k, 160))
        input_at("Cancel")
        page.wait_for_timeout(80)
        interrupted = photo()
        page.wait_for_timeout(430)
        assert interrupted == photo() and interrupted[0] > zoomed[0] + 53
        print("touch cancel", interrupted, flush=True)
        # Resize away and back, or enter / exit full screen. Sub-pixel rounding is OK.
        tap("全屏预演")
        page.wait_for_timeout(230)
        tap("退出全屏")
        page.wait_for_timeout(230)
        assert max(abs(a - b) for a, b in zip(interrupted, photo())) < 1.5
        # Pick a double tap on the busy wall, where a neighbouring line could otherwise steal it.
        page.touchscreen.tap(169, 169)
        page.wait_for_timeout(76)
        page.touchscreen.tap(169, 169)
        page.wait_for_timeout(500)
        assert at(".stage canvas").get_attribute("aria-label") == line
        assert max(abs(a - b) for a, b in zip(initial, photo())) < 1.5
        expect(at(".grip-card")).to_have_count(0)
        at(".wall-picker").tap()
        page.wait_for_timeout(430)
        grip = at(".sheet-grab")
        start = grip.bounding_box()["y"]
        input_at("Start", (197, start + 14))
        for k in range(1, 17):
            input_at("Move", (197, start + 14 + 12 * k))
        assert grip.bounding_box()["y"] > start + 170
        input_at("Cancel")
        page.wait_for_timeout(450)
        assert abs(grip.bounding_box()["y"] - start) < 1
        input_at("Start", (197, start + 14))
        for k in range(1, 17):
            input_at("Move", (197, start + 14 + 12 * k))
        input_at("End")
        expect(at("dialog")).to_have_count(0)
        page.wait_for_timeout(420)
        expect(at(".step-counter strong")).to_have_text(first_step)
        assert not errors, errors
        print("full screen restore, double tap, sheet cancel and release OK", flush=True)
        tap("3D 空间预演")
        orbit = at("dialog.orbit canvas")
        expect(orbit).to_have_attribute("data-surface", "webgl")
        page.wait_for_timeout(540)
        rect = orbit.bounding_box()
        x, y = rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] / 2
        input_at("Start", (x - 47, y), (x + 47, y))
        for k in range(1, 15):
            input_at("Move", (x - 47 - k * 3, y), (x + 47 + k * 3, y))
        input_at("End")
        page.wait_for_timeout(120)
        expect(at(".orbit-zoom")).to_have_text("1.9×", timeout=1500)
        tap("切换网格")
        tap("右侧")
        page.wait_for_timeout(450)
        expect(at(".orbit-yaw")).to_have_text("60°")
        page.screenshot(path=OUT / "touch-detail.png")
        tap("关闭")
        expect(at("dialog")).to_have_count(0)
        tap("3D 空间预演")
        page.wait_for_timeout(560)
        expect(at(".orbit-zoom")).to_have_text("1.9×", timeout=1500)
        expect(at(".orbit-yaw")).to_have_text("60°")
        expect(page.get_by_role("button", name="切换网格")).to_have_attribute("aria-pressed", "true")
        for _ in range(2):
            page.touchscreen.tap(x, y)
            page.wait_for_timeout(68)
        page.wait_for_timeout(500)
        expect(at(".orbit-zoom")).to_have_count(0)
        expect(at(".orbit-yaw")).to_have_text("32°")
        expect(page.get_by_role("button", name="切换网格")).to_have_attribute("aria-pressed", "true")
        expect(at("dialog .step-counter strong")).to_have_text(first_step)
        tap("关闭")
        expect(at("dialog")).to_have_count(0)
        assert not errors, errors
        print("3D pinch, view persistence, grid and double tap reset OK", flush=True)
    finally:
        page.screenshot(path=OUT / "touch-final.png")
        browser.close()
