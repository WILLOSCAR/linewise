"""Run actual local mask inference behind other hits, then undo/redo and save."""

import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
OUT.mkdir(exist_ok=True, parents=True)


def run(engine, mobile):
    browser = engine.launch(
        **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    viewport = {"width": 390, "height": 844} if mobile else {"width": 1640, "height": 1050}
    page = browser.new_page(viewport=viewport, is_mobile=mobile, has_touch=mobile)
    page.set_default_timeout(16000)
    at = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:150]))

    def tap(key):
        b = page.get_by_role("button", name=key, exact=True)
        if mobile:
            b.tap()
        else:
            b.click()

    def backup():
        tap("更多操作")
        with page.expect_download() as pending:
            tap("导出照片与记录")
        item = pending.value
        w = json.loads(item.path().read_text())["wall"]
        item.delete()
        return w

    def selected():
        w = backup()
        l = next(l for l in w["lines"] if l["id"] == w["current"])
        assert len(l["ids"]) == 1
        return next(h for h in w["holds"] if h["id"] == l["ids"][0])

    def press(w, x, y, ms):
        canvas = at(".stage canvas")
        box = canvas.bounding_box()
        scale = min(box["width"] / w["width"], box["height"] / w["height"])
        px = box["x"] + box["width"] / 2 + (x - 0.5) * scale * w["width"]
        py = box["y"] + box["height"] / 2 + (y - 0.5) * scale * w["height"]
        assert canvas.evaluate("(el,[x,y])=>document.elementFromPoint(x,y)===el", [px, py]), (px, py)
        page.mouse.click(px, py, delay=ms)

    try:
        page.goto(URL)
        with page.expect_file_chooser() as pending:
            tap("相册")
        pending.value.set_files(ROOT / "assets/cave.jpg")
        expect(at('[title="已保存到本机"]')).to_be_visible(timeout=35000)
        w = backup()
        assert not w.get("sample")
        tap("更多操作")
        tap("手动选一条线")
        grid = at(".hold-grid button")
        expect(grid).to_have_count(0)
        # Sample near a volume and a separate adjacent hold on this dense wall.
        for x, y in [(0.50156, 0.64468), (0.91563, 0.86690)]:
            press(w, x, y, 530)
            expect(at(".hold-panel small")).to_contain_text("局部识别")
            expect(grid).to_have_count(1)
            item = selected()
            print(engine.name, mobile, x, y, item["source"], len(item["poly"]), flush=True)
            assert item["source"] == "region" and len(item["poly"]) >= 3
            assert abs(item["x"] / w["width"] - x) < 0.005 and abs(item["y"] / w["height"] - y) < 0.005
            tap("撤销")
            expect(grid).to_have_count(0)
            tap("重做")
            expect(grid).to_have_count(1)
            assert selected() == item
            tap("撤销")
            expect(grid).to_have_count(0)
        # Reverting immediately cannot make the asynchronous result resurrect a contact.
        press(w, 0.78438, 0.83912, 515)
        tap("撤销")
        page.wait_for_timeout(450)
        expect(grid).to_have_count(0)
        assert not errors, errors
    except Exception:
        page.screenshot(path=OUT / f"retouch-{engine.name}-{mobile}.png")
        raise
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        run(p.chromium, False)
        run(p.webkit, True)
    print("PASS local masks from pixels, contact position, undo, redo, export")
