"""Use the mobile camera file picker on a non-secure origin, with no actual LAN listener."""

import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOME = "http://linewise.test:4178/"
with sync_playwright() as pw:
    for engine in ["chromium", "webkit"]:
        browser = getattr(pw, engine).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine == "chromium" else {})
        )
        page = browser.new_page(
            viewport={"width": 390, "height": 844},
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
        )
        page.set_default_timeout(25000)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)[:120]))

        def respond(route):
            if route.request.url == HOME and route.request.method == "GET":
                route.fulfill(path=ROOT / "dist/Linewise.html", content_type="text/html; charset=utf-8")
                return
            errors.append("unexpected outbound request")
            route.abort()

        page.route(re.compile(r"^https?://"), respond)
        page.goto(HOME)
        at = page.locator
        button = lambda title: page.get_by_role("button", name=title, exact=True)
        page.wait_for_selector(".move")
        assert not page.evaluate("window.isSecureContext")
        expect(at(".metadata")).to_contain_text("AI 建议")
        at(".wall-picker").tap()
        with page.expect_file_chooser() as chooser:
            button("拍摄岩墙").tap()
        assert chooser.value.element.get_attribute("capture") == "environment"
        assert chooser.value.element.get_attribute("accept") == "image/*"
        chooser.value.set_files(ROOT / "assets/quartz.jpg")
        expect(at(".loading")).to_have_count(0, timeout=20000)
        expect(at(".wall-picker")).to_contain_text("我的岩墙")
        expect(at(".metadata")).to_contain_text("AI 建议")
        expect(at(".move")).not_to_have_count(0)
        button("记一次尝试").tap()
        button("我的 Beta").tap()
        at(".attempt").first.get_by_text("未完成").tap()
        expect(at('[title="已保存到本机"]')).to_be_visible()
        page.reload()
        page.wait_for_selector(".move")
        button("线路库").tap()
        expect(at(".tile")).to_have_count(1)
        assert not errors, errors
        print(
            engine,
            "PASS plain HTTP, mobile rear-camera chooser, real local photo import, saved attempt",
        )
        browser.close()
