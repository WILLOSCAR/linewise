"""Count trusted button taps from a fresh mobile session to moving past step one.

Use a wall with two playable colours. OS decisions inside the picker are outside
the page, so this measures path length only, not user time or error correction.
"""

import os
from pathlib import Path

from playback import ROOT, URL
from playwright.sync_api import expect, sync_playwright

PHOTO = Path(os.getenv("TRIAL_PHOTO", ROOT / "assets/quartz.jpg")).resolve(strict=True)
WATCH = """
window.taps = []
document.addEventListener('click', event => {
  const b = event.target.closest('button')
  if (event.isTrusted && b) window.taps.push(b.getAttribute('aria-label') || b.innerText || b.title)
}, true)
"""


def run(browser, entry, switch):
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True
    )
    try:
        page.set_default_timeout(25000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)[:150]))
        page.add_init_script(WATCH)
        page.goto(URL, wait_until="commit")

        def tap(name):
            page.get_by_role("button", name=name, exact=True).tap()

        at = page.locator
        with page.expect_file_chooser() as pick:
            tap(entry)
        chooser = pick.value
        assert chooser.element.get_attribute("capture") == ("environment" if entry == "拍摄" else None)
        chooser.set_files(PHOTO)
        expect(at(".wall-picker")).to_have_text("我的岩墙", timeout=25000)
        expect(at(".loading")).to_have_count(0, timeout=25000)
        expect(at(".move")).not_to_have_count(0)
        expect(at("dialog")).to_have_count(0)
        first = at("h1").inner_text()
        actions = [entry]
        if switch:
            color = at('.palette button[aria-pressed="false"]').first
            actions.append(color.get_attribute("aria-label"))
            color.tap()
            expect(at("h1")).not_to_have_text(first)
        slider = at('input[aria-label="预演进度"]')
        assert float(slider.input_value()) == 0
        actions.append("播放")
        tap("播放")
        page.wait_for_function(
            """() => Number(document.querySelector('input[aria-label="预演进度"]').value) > 1""",
            timeout=7000,
        )
        taps = page.evaluate("window.taps")
        assert taps == actions, (taps, actions)
        assert not errors, errors
        print(browser.browser_type.name, at("h1").inner_text(), len(taps), taps, flush=True)
    finally:
        page.context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            options = {"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {}
            browser = engine.launch(**options)
            try:
                for entry in ["相册", "拍摄"]:
                    for switch in [False, True]:
                        run(browser, entry, switch)
            finally:
                browser.close()
