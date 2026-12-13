"""Exercise narrow layouts, scale calibration, local attempts and the no-model capture path."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch" / "previews"))
OUT.mkdir(parents=True, exist_ok=True)
URL = os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
with sync_playwright() as pw:
    for eng, screen in [("webkit", (390, 844)), ("chromium", (1360, 780)), ("chromium", (320, 667))]:
        browser = getattr(pw, eng).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if eng == "chromium" else {})
        )
        width, height = screen
        page = browser.new_page(
            viewport={"width": width, "height": height}, is_mobile=width < 600, has_touch=width < 600
        )
        page.set_default_timeout(7600)
        page.set_default_navigation_timeout(25000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:130]))
        page.goto(URL)
        at = page.locator
        page.wait_for_selector(".move", timeout=18000)
        button = lambda x: page.get_by_role("button", name=x, exact=True)
        click = lambda x: button(x).click()
        snap = lambda x: page.wait_for_timeout(240) or page.screenshot(path=OUT / f"m{width}-{x}.png")
        # Capture the resting pose after the first route reveal has completed.
        page.wait_for_timeout(920)
        snap("start")
        click("172 cm")
        snap("settings")
        click("在照片上用已知距离校准")
        ref = at(".reference")
        ref.wait_for(state="visible")
        page.wait_for_timeout(220)
        box = ref.bounding_box()
        for y in [0.26, 0.51]:
            ref.click(position={"x": box["width"] * 0.47, "y": box["height"] * y})
        expect(button("使用这个比例")).to_be_enabled()
        print(eng, screen, at('.calibrate [role="status"]').inner_text(), flush=True)
        snap("calib")
        click("使用这个比例")
        page.get_by_label("线路名称").fill("测试大跨与肩髋" + str(width))
        page.get_by_label("岩馆等级").fill("V4")
        click("青色高亮")
        click("应用设置")
        expect(at("h1")).to_contain_text("测试大跨")
        click("保存岩墙")
        click("更多操作")
        click("复制为备选 Beta")
        click("记一次尝试")
        click("再记一次")
        click("这次完攀")
        click("我的 Beta")
        expect(at(".attempt")).to_have_count(2)
        at("textarea").fill("右脚踩稳再抬左脚")
        page.wait_for_timeout(600)
        expect(at('[title="已保存到本机"]')).to_be_visible()
        snap("notes")
        click("线路库")
        expect(at(".tile p")).to_contain_text("右脚")
        snap("library")
        click("回到读线")
        click("框选精读")
        click("透视校正")
        rect = at(".stage canvas").bounding_box()
        for x, y in [(0.26, 0.3), (0.71, 0.29), (0.75, 0.71), (0.21, 0.74)]:
            at(".stage canvas").click(position={"x": rect["width"] * x, "y": rect["height"] * y})
        snap("rectify")
        click("取消框选")
        at(".wall-picker").click()
        snap("source")
        page.get_by_role("checkbox", name="自动识别岩点和线路", exact=True).uncheck()
        at('input[aria-label="导入照片"]').set_input_files(ROOT / "assets/slate.jpg")
        expect(at(".loading")).to_have_count(0)
        expect(at(".hold-grid button")).to_have_count(0)
        expect(at(".metadata")).to_contain_text("手动标点")
        print(
            "PASS: measure, settings, duplicate, two attempts, autosave, manual photo, errors",
            errors,
            flush=True,
        )
        assert not errors
        browser.close()
