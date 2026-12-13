"""Opt-in body preferences and exact crops survive rotations, new photos and reload."""

import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(exist_ok=True, parents=True)
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())


def run(engine):
    mobile = engine.name == "webkit"
    browser = engine.launch(**({} if mobile else {"channel": os.getenv("CHROME_CHANNEL", "chrome")}))
    size = {"width": 390, "height": 844} if mobile else {"width": 1320, "height": 830}
    page = browser.new_page(viewport=size, is_mobile=mobile, has_touch=mobile)
    page.set_default_timeout(18000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:130]))
    at = page.locator

    def button(key):
        return page.get_by_role("button", name=key, exact=True)

    def click(key):
        button(key).click()

    def ready():
        expect(at(".loading")).to_have_count(0, timeout=30000)
        expect(at('[title="已保存到本机"]')).to_be_visible()

    def album(name):
        with page.expect_file_chooser() as ch:
            click("相册")
        ch.value.set_files(ROOT / "assets" / name)
        ready()

    def wall():
        click("更多操作")
        with page.expect_download() as process:
            click("导出照片与记录")
        download = process.value
        w = json.loads(download.path().read_text())["wall"]
        download.delete()
        return w

    def settings():
        click("更多操作")
        click("线路名称、等级与身材")

    def XY(x, y):
        canvas = at(".stage canvas")
        b = canvas.bounding_box()
        s = min(b["width"] / w["width"], b["height"] / w["height"])
        return b["x"] + b["width"] / 2 + (x - 0.5) * w["width"] * s, b["y"] + b["height"] / 2 + (
            y - 0.5
        ) * w["height"] * s

    def move_corner(a, b):
        page.mouse.move(*XY(*a))
        page.mouse.down()
        page.mouse.move(*XY(*b), steps=12)
        page.wait_for_timeout(80)
        page.screenshot(path=OUT / f"{engine.name}-adjust.png")
        page.mouse.up()

    try:
        page.goto(URL)
        album("slate.jpg")
        settings()
        for i, v in enumerate([165, 168, 500]):
            at(".measurement input").nth(i).fill(str(v))
        default = page.get_by_label("新照片沿用此身高与臂展", exact=True)
        expect(default).not_to_be_checked()
        default.check()
        click("应用设置")
        ready()
        w = wall()
        assert w["profile"] == {"height": 165, "span": 168, "wall": 500}
        click("我的 Beta")
        click("框选精读")
        click("透视校正")
        page.wait_for_timeout(350)
        for pt in [(0.20, 0.19), (0.80, 0.19), (0.80, 0.81), (0.20, 0.81)]:
            page.mouse.click(*XY(*pt))
        expect(button("校正并精读")).to_be_visible()
        page.set_viewport_size({"width": size["height"], "height": size["width"]})
        page.wait_for_timeout(450)
        expect(button("校正并精读")).to_be_visible()
        page.set_viewport_size(size)
        page.wait_for_timeout(450)
        expect(button("校正并精读")).to_be_visible()
        move_corner((0.80, 0.81), (0.80, 0.69))
        click("校正并精读")
        ready()
        crop = wall()
        assert w["id"] != crop["id"]
        assert abs(crop["height"] / w["height"] - 0.56) < 0.015, (crop["height"], w["height"])
        assert 273 <= crop["profile"]["wall"] <= 287, crop["profile"]
        assert crop["profile"]["span"] == 168 and crop["profile"]["height"] == 165
        page.reload()
        ready()
        album("quartz.jpg")
        personal = wall()
        assert personal["profile"] == {"height": 165, "span": 168, "wall": 420}, personal["profile"]
        settings()
        expect(default).to_be_checked()
        default.uncheck()
        click("应用设置")
        ready()
        album("chalk.jpg")
        assert wall()["profile"] == {"height": 172, "span": 174, "wall": 420}
        click("线路库")
        expect(at(".tile")).to_have_count(4)
        assert not errors, errors
        print(
            engine.name,
            "PASS 500cm →",
            crop["profile"]["wall"],
            "cm, original retained, separate height on new wall, opt-out",
        )
    except Exception:
        page.screenshot(path=OUT / f"{engine.name}-failure.png")
        raise
    finally:
        browser.close()


with sync_playwright() as pw:
    run(pw.webkit)
    run(pw.chromium)
