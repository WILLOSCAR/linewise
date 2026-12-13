"""The move scrubber retimes the actual joints. Lifting or returning must not jump a step."""

import os
from playwright.sync_api import sync_playwright, expect
from navigation import URL, ROOT, OUT


def run(browser, w, h):
    name = browser.browser_type.name
    p = browser.new_page(
        viewport={"width": w, "height": h},
        has_touch=True,
        is_mobile=w < 840,
        reduced_motion="reduce" if w == 320 else "no-preference",
    )
    p.set_default_timeout(7500)
    p.set_default_navigation_timeout(25000)
    p.add_init_script("""{
        const write = Storage.prototype.setItem
        window.savedPositions = 0
        Storage.prototype.setItem = function(key,value){
            if (key.startsWith('linewise.step.')) window.savedPositions++
            return write.call(this, key, value)
        }
    }""")
    at = p.locator
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)[:150]))
    btn = lambda s: p.get_by_role("button", name=s, exact=True)
    rail = at(".phases:visible")
    part = at(".phases:visible button")
    step = at(".step-counter strong")
    clock = at('input[aria-label="预演进度"]')

    def value():
        return float(clock.input_value())

    cdp = p.context.new_cdp_session(p) if name == "chromium" and w < 840 else None

    def event(kind, u):
        x, y = box["x"] + box["width"] * u, box["y"] + box["height"] / 2
        if cdp:
            cdp.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touch" + kind,
                    "touchPoints": ([{"id": 0, "x": x, "y": y}] if kind in ("Start", "Move") else []),
                },
            )
            p.wait_for_timeout(43)
        elif kind == "Start":
            p.mouse.move(x, y)
            p.mouse.down()
        elif kind == "Move":
            p.mouse.move(x, y, steps=3)
        elif kind == "End":
            p.mouse.up()

    try:
        p.goto(URL, wait_until="commit")
        with p.expect_file_chooser() as choose:
            btn("相册").tap()
        choose.value.set_files(ROOT / "assets" / "quartz.jpg")
        expect(at(".stage.finding")).to_be_visible(timeout=21000)
        btn("下一步").tap()
        btn("下一步").tap()
        expect(step).to_have_text("02")
        expect(at(".stored")).to_be_visible()
        p.wait_for_timeout(600)
        part.first.tap()
        assert abs(value() - 1.15) < 0.002
        part.nth(1).tap()
        assert abs(value() - 1.54) < 0.002
        part.last.tap()
        assert abs(value() - 2) < 0.002
        box = rail.bounding_box()
        if cdp:
            event("Start", 0.89)
            event("Move", 0.22)
            assert 1 < value() < 1.16, value()
            event("Cancel", 0)
            assert abs(value() - 2) < 0.002
        event("Start", 0.83)
        event("Move", 0.48)
        expect(rail.locator(".phase-tip")).to_be_visible(timeout=700)
        assert 1.39 < value() < 1.57
        writes = p.evaluate("savedPositions")
        pixels = [at(".stage > canvas").evaluate("e=>e.toDataURL('image/jpeg',.52).length")]
        for u, i in [(0.91, 2), (0.55, 1), (0.21, 0), (-0.04, 0), (0.42, 1)]:
            event("Move", u)
            expect(part.nth(i)).to_have_attribute("aria-pressed", "true", timeout=500)
            expect(step).to_have_text("02")
            pixels.append(at(".stage > canvas").evaluate("e=>e.toDataURL('image/jpeg',.52).length"))
        assert len(set(pixels)) >= 4, pixels
        p.screenshot(path=OUT / f"{name}-{w}-phase.png")
        assert p.evaluate("savedPositions") == writes, "scrubbing should leave storage alone"
        sampled = value()
        event("End", 0.42)
        p.wait_for_timeout(260)
        assert p.evaluate("savedPositions") == writes + 1
        assert abs(value() - sampled) < 0.006, (sampled, value())
        expect(rail.locator(".phase-tip")).to_have_count(0)
        expect(btn("播放")).to_be_visible()
        part.nth(1).press("ArrowRight")
        assert value() > sampled
        part.nth(1).press("ArrowLeft")
        assert abs(value() - sampled) < 0.003
        p.wait_for_timeout(180)
        p.reload()
        expect(step).to_have_text("02", timeout=16000)
        assert abs(value() - sampled) < 0.003, (sampled, value())
        expect(btn("播放")).to_be_visible()
        expect(at(".counts")).to_contain_text("0 次尝试")
        assert not errors, errors
        print(name, w, "tap, drag, feedback, frames, key nudge and reload at", value())
    except Exception:
        p.screenshot(path=OUT / f"{name}-{w}-phase-error.png")
        raise
    finally:
        p.context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                for w, h in [(390, 844), (320, 568), (1280, 800)]:
                    run(b, w, h)
            finally:
                b.close()
