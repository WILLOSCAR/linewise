"""Check actual control names and landmarks. Set AXE_JS for an optional deeper scan."""

from pathlib import Path
import os
from playwright.sync_api import expect, sync_playwright
from playback import URL
from button_names import REWIND, SPEED


def run(engine, w, h, axe):
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = browser.new_page(
        viewport={"width": w, "height": h}, has_touch=True, is_mobile=w < 500, reduced_motion="reduce"
    )
    page.set_default_timeout(12000)
    errors = []
    steps = []

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def tap(name):
        button(name).tap()

    def back():
        page.keyboard.press("Escape")
        page.wait_for_timeout(125)

    def check(tag):
        if not axe:
            return
        page.wait_for_timeout(135)
        result = page.evaluate("""async () => {
           const r = await axe.run(document, {runOnly:{type:'tag',
              values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},
              resultTypes:['violations']})
           return r.violations.map(v => [v.id, v.nodes.map(n => n.target)])
        }""")
        steps.append(tag)
        if result:
            errors.append((tag, result))

    try:
        page.goto(URL)
        page.wait_for_selector(".move", timeout=20000)
        if axe:
            page.add_script_tag(path=axe)
        expect(page.get_by_role("main")).to_have_count(1)
        expect(button(REWIND)).to_be_visible()
        expect(button(SPEED)).to_be_visible()
        expect(button("3D 空间预演")).to_be_visible()
        current = page.locator('.poses:visible button[aria-current="step"]')
        expect(current).to_have_count(1)
        label = current.get_attribute("aria-label")
        assert label and current.locator("span").inner_text() in label
        assert current.locator("small").inner_text() in label
        check("main")
        page.locator(".macro:visible").first.tap()
        expect(page.locator(".film-play")).to_be_visible()
        check("single move")
        tap("关闭岩点详情")
        page.locator(".cue-trigger").focus()
        page.keyboard.press("ArrowUp")
        expect(page.locator(".cue-rail")).to_be_visible()
        check("quick cue")
        back()
        expect(page.locator(".cue-rail")).to_have_count(0)
        button("3D 空间预演").focus()
        page.keyboard.press("Enter")
        expect(page.get_by_role("dialog", name="空间预演")).to_be_visible()
        expect(button(REWIND)).to_have_count(1)
        check("3d")
        back()
        expect(button("3D 空间预演")).to_be_focused()
        tap(SPEED)
        tap("0.5×")
        expect(button("0.5× · 播放速度")).to_be_visible()
        tap(REWIND)
        expect(current).to_have_accessible_name("00 起步")
        tap("对比 Beta")
        check("compare")
        tap("结束对比")
        tap("图层")
        check("layers")
        back()
        page.locator("button.title").tap()
        check("map")
        back()
        tap("框选精读")
        check("perspective")
        back()
        tap("172 cm")
        check("dimensions")
        back()
        tap("编辑岩点")
        check("edit")
        tap("我的 Beta")
        check("beta")
        tap("动作预演")
        page.locator(".wall-picker").tap()
        check("photos")
        back()
        tap("保存岩墙")
        expect(page.locator(".stored")).to_be_attached()
        tap("更多操作")
        check("options")
        tap("导出预演")
        check("export")
        back()
        tap("线路库")
        expect(page.get_by_role("main", name="线路库")).to_be_visible()
        check("library")
        assert not errors, errors
        print(
            engine.name,
            w,
            "step, speed, pose, 3D focus return, main landmark OK",
            len(steps),
            "axe scans",
            flush=True,
        )
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        path = Path(os.environ["AXE_JS"]) if os.environ.get("AXE_JS") else None
        for engine in os.getenv("BROWSERS", "chromium webkit").split():
            for size in [(390, 844), (1280, 800), (320, 667)]:
                run(getattr(pw, engine), *size, path)
