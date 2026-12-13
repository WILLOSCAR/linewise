"""Real photo, spatial selection, contact notes, favorite and alternate histories."""

import os
from pathlib import Path
from button_names import REWIND
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
OUT.mkdir(exist_ok=True, parents=True)


def run(engine, width, height):
    mobile = width < 840
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = browser.new_page(
        viewport={"width": width, "height": height}, has_touch=mobile, is_mobile=mobile
    )
    page.set_default_timeout(12000)
    at = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:110]))

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def click(label):
        if mobile:
            button(label).tap()
        else:
            button(label).click()

    def stored():
        expect(at('[title="已保存到本机"]')).to_be_visible()

    def snap(key):
        page.wait_for_timeout(360)
        page.screenshot(path=OUT / f"{key}-{width}.png")

    try:
        page.goto(URL)
        with page.expect_file_chooser() as catch:
            click("相册")
        catch.value.set_files(ROOT / "assets/slate.jpg")
        stored()
        expect(at(".wall-picker")).to_contain_text("我的岩墙")
        color = at("h1").inner_text()
        at(".palette .all").click()
        expect(at(".atlas-map image")).to_have_count(1)
        assert at(".atlas-lines button").count() > 1
        snap("map")
        # Click a different real polygon using its rendered bounding box, not a pre-arranged coordinate.
        polygon = at(".atlas-path[data-current=no] polygon").first
        handle = polygon.evaluate(
            """p=>{const r=p.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}"""
        )
        if mobile:
            page.touchscreen.tap(*handle)
        else:
            page.mouse.click(*handle)
        expect(at(".atlas")).to_have_count(0)
        expect(at("h1")).not_to_have_text(color)
        at(".palette button").first.click()
        expect(at("h1")).to_have_text(color)
        click("下一步")
        click("下一步")
        stored()
        click("收藏这条线路")
        expect(button("取消收藏")).to_be_visible()
        click("我的 Beta")
        click("先稳脚")
        expect(at("textarea")).to_have_value(at(".cue-prompt span").inner_text() + "，先稳脚")
        stored()
        reminder = button("回看第 2 步，先稳脚")
        expect(reminder).to_be_visible()
        snap("cues")
        click("上一步")
        expect(at(".step-counter strong")).to_have_text("01")
        reminder.click()
        expect(at(".step-counter strong")).to_have_text("02")
        expect(at(".saved-cue:visible")).to_contain_text("先稳脚")
        snap("recalled")
        group_size = int(at(".palette button[aria-pressed=true] .color-count").inner_text())
        click("对比 Beta")
        original_step = at(".step-counter strong").inner_text()
        click("另存 B")
        expect(at("h1")).not_to_have_text(color)
        other = at("h1").inner_text()
        click(REWIND)
        stored()
        expect(button("收藏这条线路")).to_be_visible()
        at(".palette button[aria-pressed=true]").click()
        expect(at(".atlas-lines button")).to_have_count(group_size + 1)
        snap("variants")
        click("关闭")
        click("记一次尝试")
        stored()
        click("线路库")
        snap("library")
        click("在攻")
        expect(at(".tile strong")).to_have_text(other)
        click("收藏")
        expect(at(".tile strong")).to_have_text(color)
        expect(at(".tile p")).to_contain_text("先稳脚")
        at(".tile").click()
        expect(at("h1")).to_have_text(color)
        expect(at(".counts")).to_contain_text("0 次尝试")
        stored()
        page.reload()
        expect(at("h1")).to_have_text(color)
        # A was last paused at the branch point. B has its own playhead.
        expect(at(".step-counter strong")).to_have_text(original_step)
        click(REWIND)
        click("下一步")
        click("下一步")
        expect(at(".saved-cue:visible")).to_contain_text("先稳脚")
        click("线路库")
        click("收藏")
        click("取消收藏")
        expect(at(".tile")).to_have_count(0)
        click("全部")
        expect(at(".tile")).to_have_count(1)
        assert not errors, errors
        print(engine.name, width, "map, branch, shortcut, favorite, filter, reload passed", flush=True)
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine, width, height in [
            (pw.chromium, 390, 844),
            (pw.webkit, 320, 667),
            (pw.webkit, 1280, 800),
        ]:
            run(engine, width, height)
