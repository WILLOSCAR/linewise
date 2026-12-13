"""The note shortcut must save one cue on the intended step and never log a climb."""

import os
from playwright.sync_api import expect, sync_playwright
from navigation import ROOT, OUT, URL
from wall_intent import READ


def run(browser, w, h):
    engine = browser.browser_type.name
    page = browser.new_page(
        viewport=dict(width=w, height=h),
        is_mobile=w < 840,
        has_touch=True,
        reduced_motion="reduce" if w == 320 else "no-preference",
    )
    page.set_default_timeout(7000)
    page.set_default_navigation_timeout(25000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:180]))
    at = page.locator
    btn = lambda n: page.get_by_role("button", name=n, exact=True)
    tip = at(".cue-rail")
    trigger = at(".tabs").get_by_role("button", name="我的 Beta", exact=True)

    def line():
        expect(at(".stored")).to_be_visible()
        wall = page.evaluate(READ)
        return next(l for l in wall["lines"] if l["id"] == wall["current"])

    def start():
        box = trigger.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        expect(tip).to_be_visible(timeout=1300)
        page.wait_for_timeout(230)

    try:
        page.goto(URL, wait_until="commit")
        with page.expect_file_chooser() as photo:
            btn("相册").tap()
        photo.value.set_files(ROOT / "assets" / "quartz.jpg")
        expect(at(".stage.finding")).to_be_visible(timeout=22000)
        btn("下一步").tap()
        btn("下一步").tap()
        page.wait_for_timeout(530)
        expect(at(".step-counter strong")).to_have_text("02")
        base = line()
        start()
        page.mouse.move(5, 5)
        page.mouse.up()
        expect(tip).to_have_count(0)
        expect(at("main.play")).to_be_visible()
        assert line()["beta"] == base["beta"]
        start()
        pick = tip.get_by_role("button", name="转髋", exact=True)
        hit = pick.bounding_box()
        assert (
            hit["x"] >= 0
            and hit["y"] >= 0
            and hit["x"] + hit["width"] <= w
            and hit["y"] + hit["height"] <= h
        )
        page.mouse.move(hit["x"] + hit["width"] / 2, hit["y"] + hit["height"] / 2, steps=4)
        expect(at(".cue-rail .aiming")).to_contain_text("转髋")
        page.wait_for_timeout(185)
        page.screenshot(path=OUT / f"{engine}-{w}-cue.png")
        page.mouse.up()
        expect(at("main.play")).to_be_visible()
        expect(at(".toast")).to_contain_text("转髋")
        expect(at(".step-counter strong")).to_have_text("02")
        note = line()["beta"]
        assert "转髋" in note and "第 2 步" in note
        at(".toast button").tap()
        assert line()["beta"] == base["beta"]
        start()
        page.mouse.up()
        expect(tip).to_be_visible()
        page.keyboard.press("Escape")
        expect(tip).to_have_count(0)
        trigger.focus()
        page.keyboard.press("ArrowUp")
        expect(tip).to_be_visible()
        tip.get_by_role("button", name="换脚", exact=True).tap()
        expect(at(".toast")).to_contain_text("换脚")
        expect(at(".counts")).to_contain_text("0 次尝试")
        assert "换脚" in line()["beta"]
        trigger.tap()
        expect(at("textarea")).to_have_value(line()["beta"])
        at(".note-links button").first.tap()
        expect(at(".step-counter strong")).to_have_text("02")
        page.reload()
        expect(at(".step-counter strong")).to_have_text("02")
        expect(at(".counts")).to_contain_text("0 次尝试")
        assert line()["beta"].count("换脚") == 1 and "转髋" not in line()["beta"]
        assert not errors, errors
        print(engine, w, "drag away, slide-to-tag, undo, Escape, keyboard, tap, jump, reload OK")
    except Exception:
        page.screenshot(path=OUT / f"{engine}-{w}-quick-error.png")
        raise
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
                for w, h in [(390, 844), (320, 568), (1280, 800), (740, 390)]:
                    run(b, w, h)
            finally:
                b.close()
