"""Seed a route using two real model detections, verify preview, acceptance and undo."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch" / "previews"))
OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    for engine, mobile in [("chromium", False), ("webkit", True)]:
        browser = getattr(pw, engine).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine == "chromium" else {})
        )
        page = browser.new_page(
            viewport=({"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900}),
            is_mobile=mobile,
            has_touch=mobile,
        )
        page.set_default_timeout(15000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:140]))
        page.goto(os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri()))
        page.wait_for_selector(".move")
        at = page.locator

        def click(name):
            button = page.get_by_role("button", name=name, exact=True)
            if mobile:
                button.tap()
            else:
                button.click()

        def extract():
            click("更多操作")
            with page.expect_download() as event:
                click("导出照片与记录")
            return json.loads(event.value.path().read_text())["wall"]

        wall = extract()
        original = wall["lines"][0]
        holds = {h["id"]: h for h in wall["holds"]}
        click("编辑岩点")
        click("自选线路")
        expect(at(".hold-grid button")).to_have_count(0)
        page.wait_for_timeout(300)
        canvas = at(".stage canvas")
        box = canvas.bounding_box()
        k = min(box["width"] / wall["width"], box["height"] / wall["height"])
        for i, key in enumerate(["start", "top"]):
            hold = holds[original[key]]
            point = {
                "x": box["width"] / 2 + (hold["x"] - wall["width"] / 2) * k,
                "y": box["height"] / 2 + (hold["y"] - wall["height"] / 2) * k,
            }
            if mobile:
                canvas.tap(position=point)
            else:
                canvas.click(position=point)
            expect(at(".hold-grid button")).to_have_count(i + 1)
        expect(at(".guided")).to_be_visible()
        print(engine, at(".guided").inner_text(), flush=True)
        page.screenshot(path=OUT / (engine + "-guide.png"))
        at(".guided").click()
        assert at(".hold-grid button").count() > 4
        click("撤销")
        expect(at(".hold-grid button")).to_have_count(2)
        click("重做")
        click("完成编辑")
        updated = extract()
        assert original == updated["lines"][0]
        new = next(l for l in updated["lines"] if l["id"] == updated["current"])
        assert new["id"] != original["id"]
        assert (new["start"], new["top"]) == (original["start"], original["top"])
        assert new["plan"]["moves"] and not errors, errors
        print(
            "PASS",
            len(new["ids"]),
            "holds,",
            len(new["plan"]["moves"]),
            "moves, anchors preserved",
            flush=True,
        )
        browser.close()
