"""A finger can correct its aim after holding. A second finger cancels precision input."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())


def check(engine):
    chromium = engine.name == "chromium"
    browser = engine.launch(**({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if chromium else {}))
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2
    )
    page.set_default_timeout(9000)
    page.set_default_navigation_timeout(25000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:160]))
    at = page.locator
    cdp = page.context.new_cdp_session(page) if chromium else None

    def tap(text):
        page.get_by_role("button", name=text, exact=True).tap()

    def dispatch(kind, *points):
        if cdp:
            inputs = [
                {"x": x, "y": y, "id": i, "radiusX": 5, "radiusY": 5} for i, (x, y) in enumerate(points)
            ]
            cdp.send("Input.dispatchTouchEvent", {"type": "touch" + kind, "touchPoints": inputs})
        elif kind == "Start":
            page.mouse.move(*points[0])
            page.mouse.down()
        elif kind == "Move":
            page.mouse.move(*points[0])
        else:
            page.mouse.up()

    def backup():
        tap("更多操作")
        with page.expect_download() as event:
            tap("导出照片与记录")
        download = event.value
        wall = json.loads(download.path().read_text())["wall"]
        download.delete()
        return wall

    try:
        page.goto(URL)
        with page.expect_file_chooser() as event:
            tap("相册")
        event.value.set_files(ROOT / "assets/cave.jpg")
        expect(at('[title="已保存到本机"]')).to_be_visible(timeout=24000)
        w = backup()
        tap("更多操作")
        tap("手动选一条线")
        grid = at(".hold-grid button")
        expect(grid).to_have_count(0)
        rect = at(".stage canvas").bounding_box()
        s = min(rect["width"] / w["width"], rect["height"] / w["height"])
        x = rect["x"] + rect["width"] / 2 + 0.00156 * s * w["width"]
        y = rect["y"] + rect["height"] / 2 + 0.14468 * s * w["height"]
        lens = at(".press-meter[data-ready=yes]")

        def hold():
            dispatch("Start", (x - 23, y - 14))
            page.wait_for_timeout(510)
            expect(lens).to_be_visible(timeout=2000)
            for step in range(1, 7):
                f = 1 - step / 6
                dispatch("Move", (x - f * 23, y - f * 14))
            expect(lens).to_be_visible()

        if cdp:
            hold()
            dispatch("Cancel")
            expect(lens).to_have_count(0)
            expect(grid).to_have_count(0)
            hold()
            dispatch("Start", (x, y), (x + 45, y - 7))
            expect(lens).to_have_count(0)
            dispatch("End")
            expect(grid).to_have_count(0)

        hold()
        page.screenshot(path=OUT / f"lens-{engine.name}.png")
        dispatch("End")
        expect(lens).to_have_count(0)
        expect(grid).to_have_count(1)
        expect(at(".hold-panel small")).to_contain_text("局部识别")
        after = backup()
        line = next(l for l in after["lines"] if l["id"] == after["current"])
        assert len(line["ids"]) == 1
        mark = next(h for h in after["holds"] if h["id"] == line["ids"][0])
        assert abs(mark["x"] / after["width"] - 0.50156) < 0.006
        assert abs(mark["y"] / after["height"] - 0.64468) < 0.006
        tap("撤销")
        expect(grid).to_have_count(0)

        # A pan that started before the timer must never turn into an edit.
        dispatch("Start", (x - 23, y - 14))
        dispatch("Move", (x, y))
        page.wait_for_timeout(510)
        expect(lens).to_have_count(0)
        dispatch("End")
        expect(grid).to_have_count(0)
        assert not errors, errors
        print(
            engine.name,
            "touch" if cdp else "pointer",
            "PASS drift, mask, undo, pan",
            "cancel, second finger" if cdp else "",
        )
    except Exception:
        page.screenshot(path=OUT / f"lens-failure-{engine.name}.png")
        raise
    finally:
        browser.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            check(engine)
