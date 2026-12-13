"""Inspect a move in the real wall without losing global playback state."""

import os
import re

from button_names import REWIND
from navigation import OUT, URL
from playwright.sync_api import expect, sync_playwright


def test_review(browser):
    engine = browser.browser_type.name
    for width, height in [(390, 844), (320, 568), (375, 667), (1280, 800), (740, 352)]:
        reduced = width == 320
        mobile = width < 840
        page = browser.new_page(
            viewport={"width": width, "height": height},
            is_mobile=mobile,
            has_touch=True,
            device_scale_factor=1,
            reduced_motion="reduce" if reduced else "no-preference",
        )
        at = page.locator
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:145]))

        def tap(n):
            if n in ("暂停特写", "重看这一步", "继续特写"):
                n = re.compile("^" + n + " · ")
            page.get_by_role("button", name=n, exact=True).tap()

        def shot(suffix):
            page.screenshot(path=OUT / f"{engine}-{width}-{suffix}.png")

        try:
            page.goto(URL)
            page.wait_for_selector(".move", timeout=20000)
            page.wait_for_timeout(1070)
            main = at('input[aria-label="预演进度"]')
            pos = main.input_value()
            route = at("h1").inner_text()
            assert float(pos) > 0
            at(".macro:visible").first.tap()
            pane = at(".grip-card")
            expect(pane).to_be_visible()
            expect(at(".film-play")).to_be_visible()
            local = at('input[aria-label="特写进度"]')
            pic = at(".film-play canvas")
            page.wait_for_timeout(350)
            if reduced:
                assert float(local.input_value()) == 1
                tap("重看这一步")
                page.wait_for_timeout(180)
            first = float(local.input_value())
            assert 0 < first < 1
            before = pic.evaluate("el=>el.toDataURL()")
            page.wait_for_timeout(280)
            after = pic.evaluate("el=>el.toDataURL()")
            assert after != before and float(local.input_value()) > first
            tap("暂停特写")
            once = local.input_value()
            shot("lens")
            rect = pane.bounding_box()
            assert rect["x"] >= -1 and rect["y"] >= -1
            assert rect["x"] + rect["width"] <= width + 1 and rect["y"] + rect["height"] <= height + 1
            assert pane.evaluate("el=>el.scrollWidth-el.clientWidth") < 2
            overflow = pane.evaluate("el=>el.scrollHeight-el.clientHeight")
            if width in [390, 375, 320, 1280]:
                assert overflow <= 1, (width, overflow)
            page.wait_for_timeout(130)
            assert local.input_value() == once
            local.focus()
            page.keyboard.press("Home")
            assert float(local.input_value()) < 0.02
            tap("继续特写")
            expect(page.get_by_role("button", name=re.compile("^重看这一步 · "))).to_be_visible(
                timeout=4200
            )
            assert float(local.input_value()) == 1
            assert main.input_value() == pos
            tap("关闭岩点详情")
            expect(pane).to_have_count(0)
            assert main.input_value() == pos and at("h1").inner_text() == route
            tap(REWIND)
            entry = at(".entry:visible").first
            expect(entry).to_be_visible()
            grips = entry.locator("button.entry-grip")
            assert grips.count() >= 1
            role = grips.first.get_attribute("aria-label")
            assert re.search(r"(双手|左手)", role)
            shot("entry")
            grips.first.tap()
            expect(pane).to_be_visible()
            expect(at(".film-play")).to_have_count(0)
            tap("关闭岩点详情")
            assert float(main.input_value()) == 0
            assert not errors, errors
            print(
                engine,
                width,
                "inspect, pause, scrub, restore",
                pos,
                "overflow",
                overflow,
                "start",
                role,
                flush=True,
            )
        finally:
            page.context.close()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                test_review(b)
            finally:
                b.close()
