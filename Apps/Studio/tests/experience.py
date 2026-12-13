"""Measure interactions on the real, streamed artifact. Page scripts are unmodified."""

import os
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlparse, unquote

from button_names import REWIND, SPEED
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(exist_ok=True, parents=True)
FILE = (
    Path(unquote(urlparse(os.environ["STUDIO_URL"]).path))
    if os.getenv("STUDIO_URL", "").startswith("file:")
    else ROOT / "dist/Linewise.html"
)


@contextmanager
def streamed():
    payload = FILE.read_bytes()
    size = payload.index(b'<script type="application/json" id="assets">')
    release = Event()
    premature = Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path != "/":
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload[:size])
            self.wfile.flush()
            if not release.wait(timeout=20):
                premature.set()
            self.wfile.write(payload[size:])

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield "http://127.0.0.1:%d/" % server.server_port, release, premature
        finally:
            release.set()
            server.shutdown()
            thread.join(timeout=3)


def run(engine, width, height):
    mobile = width <= 840
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    with streamed() as (url, release, premature):
        page = browser.new_page(
            viewport={"width": width, "height": height},
            has_touch=mobile,
            is_mobile=mobile,
            reduced_motion="reduce" if width == 320 else "no-preference",
        )
        page.set_default_timeout(9500)
        at = page.locator

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        def tap(name):
            if mobile:
                button(name).tap()
            else:
                button(name).click()

        def visible(selector):
            box = at(selector).bounding_box()
            assert (
                box
                and -1 <= box["x"] <= width - box["width"] + 1
                and -1 <= box["y"] <= height - box["height"] + 1
            ), (selector, box, width, height)

        external, errors = [], []
        page.on("pageerror", lambda e: errors.append(str(e)[:180]))
        page.on(
            "request",
            lambda r: external.append(r.url[:90])
            if r.url.startswith(("http:", "https:")) and not r.url.startswith(url)
            else None,
        )
        try:
            page.goto(url, wait_until="commit")
            expect(at("header .new")).to_be_visible()
            assert page.evaluate("document.readyState") == "loading"
            with page.expect_file_chooser() as catching:
                tap("拍摄" if mobile else "相册")
            chooser = catching.value
            assert chooser.element.get_attribute("capture") == ("environment" if mobile else None)
            chooser.set_files(ROOT / "assets/slate.jpg")
            expect(at(".scan-tag")).to_have_text("我的岩墙")
            assert not premature.is_set()
            if mobile:
                visible("header .album")
                assert page.locator("header .album").evaluate("""button=>{
                  const r=button.getBoundingClientRect()
                  return r.top>innerHeight-85 && button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
                }"""), "scan panel is intercepting the album"
            release.set()
            expect(at(".move")).not_to_have_count(0, timeout=18000)
            expect(at("dialog")).to_have_count(0)
            expect(at(".wall-picker")).to_have_text("我的岩墙")
            expect(at('[title="已保存到本机"]')).to_be_visible()
            expect(at(".step-counter strong")).to_have_text("00")
            assert page.evaluate("document.body.scrollWidth<=innerWidth")
            tap("下一步")
            tap("下一步")
            tap("下一步")
            expect(at(".step-counter strong")).to_have_text("03")
            visible(".session .record")
            visible(".play-group .play")
            tap(SPEED)
            tap("0.5×")
            page.wait_for_function("!!localStorage.getItem('linewise.last')")
            page.reload()
            expect(at(".wall-picker")).to_have_text("我的岩墙")
            expect(at(".step-counter strong")).to_have_text("03", timeout=3000)
            expect(button(SPEED)).to_have_text("0.5×")
            goal = at(".macro:visible").first
            number = goal.inner_text()
            phases = at(".phases:visible button")
            phases.first.click()
            expect(goal).to_contain_text("留")
            expect(at(".step-counter strong")).to_have_text("03")
            page.wait_for_timeout(320)
            page.screenshot(path=OUT / f"planted-{engine.name}-{width}.png")
            phases.nth(1).click()
            expect(goal).to_have_text(number)
            phases.last.click()
            expect(goal).to_have_text(number)
            at(".poses:visible button").nth(4).click()
            expect(at(".step-counter strong")).to_have_text("04")
            expect(at(".stage")).to_be_in_viewport(ratio=0.99)
            at(".macro:visible").first.click()
            expect(at(".grip-card")).to_be_visible()
            visible(".grip-card")
            tap("关闭岩点详情")
            tap("对比 Beta")
            expect(at(".duo")).to_be_visible()
            expect(at(".compare-switch")).to_be_visible()
            start = at(".step-counter strong").inner_text()
            tap("下一处差异")
            expect(at(".step-counter strong")).not_to_have_text(start)
            at(".compare-switch button").last.click()
            expect(at(".compare-switch button").last).to_have_attribute("aria-pressed", "true")
            tap("叠加")
            tap("结束对比")
            tap(REWIND)
            tap("循环当前动作")
            tap("3 步")
            expect(button("3 步")).to_have_attribute("aria-pressed", "true")
            tap("暂停")
            tap("退出循环")
            expect(at(".counts")).to_contain_text("0 次尝试")
            assert not errors and not external, (errors, external)
            print(
                engine.name,
                width,
                "stream→chooser→inference→3 steps→reload→inspect→compare→loop OK",
                flush=True,
            )
        finally:
            release.set()
            browser.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        for engine in (p.chromium, p.webkit):
            for width, height in [(320, 667), (390, 844), (1280, 800)]:
                run(engine, width, height)
