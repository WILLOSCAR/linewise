"""Changing the route during playback should not make the climber press play again."""

import os
from playwright.sync_api import sync_playwright, expect
from navigation import URL, ROOT, OUT, OBSERVE
from wall_intent import READ


def run(browser, w, h):
    name = browser.browser_type.name
    p = browser.new_page(viewport=dict(width=w, height=h), is_mobile=w < 840, has_touch=True)
    p.add_init_script(OBSERVE)
    p.set_default_timeout(4500)
    p.set_default_navigation_timeout(25000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)[:130]))
    q = p.locator
    btn = lambda s: p.get_by_role("button", name=s, exact=True)
    head = q('input[aria-label="预演进度"]')

    def rising():
        expect(btn("暂停")).to_be_visible(timeout=900)
        before = float(head.input_value())
        p.wait_for_timeout(280)
        assert float(head.input_value()) > before

    def paused():
        expect(btn("播放")).to_be_visible(timeout=900)
        before = head.input_value()
        p.wait_for_timeout(250)
        assert head.input_value() == before

    try:
        p.goto(URL, wait_until="commit")
        with p.expect_file_chooser() as choose:
            btn("相册").tap()
        choose.value.set_files(ROOT / "assets/quartz.jpg")
        expect(q(".stage.finding")).to_be_visible(timeout=25000)
        expect(q(".stored")).to_be_visible()
        a = q("h1").text_content()
        first = q(".palette button").first
        second = q(".palette button").nth(1)
        second.tap()
        expect(q("h1")).not_to_have_text(a)
        b = q("h1").text_content()
        paused()
        head.press("End")
        expect(btn("重新播放")).to_be_visible()
        p.wait_for_timeout(270)
        first.tap()
        paused()
        btn("下一步").tap()
        expect(q(".step-counter strong")).to_have_text("01")
        btn("播放").tap()
        rising()
        second.tap()
        expect(q("h1")).to_have_text(b)
        rising()
        assert float(head.input_value()) < 2
        first.tap()
        expect(q("h1")).to_have_text(a)
        rising()
        assert float(head.input_value()) >= 1
        btn("暂停").tap()
        paused()
        # Hit an actual off-route hold in the on-screen portion of the photo.
        expect(q(".stored")).to_be_visible()
        wall = p.evaluate(READ)
        group = next(l for l in wall["lines"] if l["title"] == b)
        own = next(l for l in wall["lines"] if l["title"] == a)
        canvas = q(".stage > canvas")
        area = canvas.bounding_box()
        left, top, width, height = p.evaluate("window.photo")
        targets = []
        for hold in wall["holds"]:
            if hold["id"] not in group["ids"] or hold["id"] in own["ids"]:
                continue
            x = left + area["x"] + hold["x"] * width / wall["width"]
            y = top + area["y"] + hold["y"] * height / wall["height"]
            if p.evaluate('([x,y])=>document.elementFromPoint(x,y)?.matches(".stage > canvas")', [x, y]):
                targets.append((hold["radius"], x, y))
        assert targets
        btn("播放").tap()
        _, x, y = max(targets)
        p.touchscreen.tap(x, y)
        expect(q("h1")).to_have_text(b)
        rising()
        btn("暂停").tap()
        paused()
        expect(q(".counts")).to_contain_text("0 次尝试")
        p.reload()
        expect(q("h1")).to_have_text(b, timeout=12000)
        paused()
        assert not errors, errors
        print(
            name,
            w,
            "pause follows pause, play follows play, completed route replays, tap to switch, reload idle OK",
            flush=True,
        )
    except Exception:
        p.screenshot(path=OUT / f"{name}-{w}-switch-error.png")
        raise
    finally:
        p.context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            b = engine.launch(
                **(
                    {"channel": os.environ.get("CHROME_CHANNEL", "chrome")}
                    if engine == pw.chromium
                    else {}
                )
            )
            try:
                for w, h in [(390, 844), (1280, 800)]:
                    run(b, w, h)
            finally:
                b.close()
