"""Inject storage and worker failures in an isolated page. No real files or browser settings are modified."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
with sync_playwright() as pw:
    for engine in ("chromium", "webkit"):
        browser = getattr(pw, engine).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine == "chromium" else {})
        )
        page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page.set_default_timeout(18000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:120]))
        page.add_init_script("""
        const RealWorker = window.Worker
        window.blockedStarts = 1
        window.Worker = class extends RealWorker {
           constructor(...args) {
              if (window.blockedStarts-- > 0) throw new Error("No worker memory available")
              super(...args)
           }
        }
        const put = IDBObjectStore.prototype.put
        window.abortSave = true
        IDBObjectStore.prototype.put = function(...args) {
           const request = put.apply(this, args)
           if (window.abortSave) this.transaction.abort()
           return request
        }
        """)
        page.goto(URL)
        at = page.locator
        button = lambda title: page.get_by_role("button", name=title, exact=True)
        page.wait_for_selector(".move")
        button("记一次尝试").tap()
        expect(at(".failure")).to_contain_text("未能保存")
        expect(at('[title="已保存到本机"]')).to_have_count(0)
        with page.expect_download() as pending:
            at(".failure").tap()
        wall = json.loads(pending.value.path().read_text())["wall"]
        line = next(l for l in wall["lines"] if l["id"] == wall["current"])
        assert wall["resolution"] == 832 and line.get("plan")
        assert len(line["attempts"]) == 1 and line["attempts"][0]["outcome"] == "unresolved"
        page.evaluate("window.abortSave = false")
        button("保存岩墙").tap()
        expect(at('[title="已保存到本机"]')).to_be_visible()
        expect(at(".failure")).to_have_count(0)
        # A page reload clears the previous worker and reruns the injection.
        page.add_init_script("""
        Object.defineProperty(window,'blockedStarts',{get:()=>3,set:()=>{},configurable:true})
        """)
        page.reload()
        expect(at(".wall-picker")).to_be_visible()
        expect(at(".hold-grid button")).to_have_count(0)
        expect(at(".move")).to_have_count(0)
        for x, y in [(0.47, 0.73), (0.56, 0.52), (0.46, 0.27)]:
            box = at(".stage canvas").bounding_box()
            at(".stage canvas").tap(position={"x": box["width"] * x, "y": box["height"] * y})
        expect(at(".hold-grid button")).to_have_count(3)
        button("完成编辑").tap()
        expect(at(".move")).not_to_have_count(0)
        button("线路库").tap()
        expect(at(".tile")).to_have_count(1)
        assert not errors, errors
        print(engine, "PASS reduced resolution, transaction abort, export, save retry, manual fallback")
        browser.close()
