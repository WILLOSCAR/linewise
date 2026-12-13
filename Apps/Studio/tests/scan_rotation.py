"""An intent belongs to a photo, including any time the remaining app data is in transit."""

from pathlib import Path
import math, sys, os
from playwright.sync_api import sync_playwright, expect
from open_to_play import TARGETS, POINT
from experience import streamed, ROOT


def run(browser, path):
    with streamed() as (url, release, premature):
        p = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        errors = []
        p.on("pageerror", lambda error: errors.append(str(error)[:160]))
        try:
            p.set_default_timeout(6500)
            p.goto(url, wait_until="commit")
            btn = lambda label: p.get_by_role("button", name=label, exact=True)
            with p.expect_file_chooser() as pick:
                btn("相册").tap()
            pick.value.set_files(path)
            image = p.locator('.aim-scan .read-photo img[src^="data:"]')
            image.evaluate("img=>img.decode()")
            u, v, title = TARGETS[path.stem]
            p.touchscreen.tap(*image.evaluate(POINT, [u, v]))
            anchor = p.locator('.scan-anchor[data-locked="true"]')
            expect(anchor).to_be_visible()
            drift = []
            for w, h in [(390, 844), (844, 390), (390, 668), (932, 430), (375, 812)]:
                p.set_viewport_size({"width": w, "height": h})
                p.wait_for_timeout(272)
                mark = anchor.bounding_box()
                current = image.evaluate(POINT, [u, v])
                distance = math.dist(
                    [mark["x"] + mark["width"] / 2, mark["y"] + mark["height"] / 2], current
                )
                drift.append(round(distance, 2))
            assert not premature.is_set()
            release.set()
            expect(p.locator("h1")).to_have_text(title, timeout=16500)
            expect(btn("暂停")).to_be_visible()
            btn("暂停").tap()
            print(browser.browser_type.name, path.name, title, drift, flush=True)
            assert max(drift) < 2.0, drift
            assert not errors, errors
        finally:
            release.set()
            p.context.close()


if __name__ == "__main__":
    paths = [Path(x).resolve(strict=True) for x in sys.argv[1:]] or [ROOT / "assets/quartz.jpg"]
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                for path in paths:
                    run(b, path)
            finally:
                b.close()
