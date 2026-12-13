"""Exercise outside-tap dismissal and real multi-wall scroll retention in a tab round-trip."""

import os
from button_names import SPEED
from playwright.sync_api import expect, sync_playwright
from navigation import ROOT, URL, OUT


def run(engine):
    browser = engine.launch(
        **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    p = browser.new_page(viewport={"width": 390, "height": 782}, has_touch=True, is_mobile=True)
    p.set_default_timeout(13000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)[:136]))
    a = p.locator

    def btn(title):
        return p.get_by_role("button", name=title, exact=True)

    def tap(title):
        btn(title).tap()

    try:
        p.goto(URL)
        p.wait_for_selector(".move")
        p.wait_for_timeout(740)
        tap(SPEED)
        expect(a(".speed-menu")).to_be_visible()
        tap("图层")
        expect(a(".speed-menu")).to_have_count(0, timeout=1500)
        expect(a(".layer-menu")).to_be_visible()
        tap("下一步")
        expect(a(".layer-menu")).to_have_count(0, timeout=1500)
        tap("3D 空间预演")
        tap(SPEED)
        tap("右侧")
        expect(a(".speed-menu")).to_have_count(0, timeout=1500)
        tap(SPEED)
        p.keyboard.press("Escape")
        expect(a("dialog.orbit")).to_be_visible()
        expect(a(".speed-menu")).to_have_count(0, timeout=1500)
        tap("关闭")
        print(engine.name, "outside tap, Esc on sheets", flush=True)
        tap("保存岩墙")
        expect(a('[title="已保存到本机"]')).to_be_visible()
        for photo in ["slate", "cave", "chalk", "quartz"]:
            with p.expect_file_chooser() as upload:
                tap("相册")
            upload.value.set_files(ROOT / "assets" / (photo + ".jpg"))
            expect(a(".loading")).to_be_visible()
            expect(a(".loading")).to_have_count(0, timeout=20000)
            expect(a('[title="已保存到本机"]')).to_be_visible()
        tap("线路库")
        expect(a(".tile")).to_have_count(5)
        p.wait_for_timeout(750)
        shelf = a(".library")
        shelf.evaluate("el=>el.scrollTo(0,el.scrollHeight)")
        p.wait_for_timeout(520)

        def scroll():
            return shelf.evaluate("el=>[el.scrollTop,el.clientHeight,el.scrollHeight]")

        pos = scroll()
        assert pos[0] > 60, pos
        p.screenshot(path=OUT / (engine.name + "-many.png"))
        tap("读线")
        p.wait_for_timeout(560)
        tap("线路库")
        p.wait_for_timeout(610)
        first = scroll()
        assert abs(first[0] - pos[0]) < 6, (pos, first)
        a(".tile").last.tap()
        expect(a(".move").first).to_be_visible()
        p.wait_for_timeout(560)
        p.evaluate("history.back()")
        expect(shelf).to_be_visible()
        p.wait_for_timeout(580)
        second = scroll()
        assert abs(second[0] - pos[0]) < 6, (pos, second)
        print(engine.name, "library position", pos, first, second, flush=True)
        assert not errors, errors
    finally:
        p.screenshot(path=OUT / (engine.name + "-shelf-position.png"))
        browser.close()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        for e in [pw.webkit, pw.chromium]:
            run(e)
