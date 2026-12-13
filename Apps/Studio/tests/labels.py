"""Check label position against the moving photo throughout a complete follow shot."""

import os
from collections import Counter
from math import hypot
from button_names import REWIND, SPEED
from playwright.sync_api import sync_playwright
from playback import URL

LOG_LABELS = """
const api=CanvasRenderingContext2D.prototype
const renderText=api.fillText, renderImage=api.drawImage
window.positions=[]
const clear=api.clearRect
const pending=new WeakSet()
api.clearRect=function(...a){
 if(this.canvas.closest('.stage'))pending.add(this)
 return clear.apply(this,a)
}
api.drawImage=function(...a){
 if(pending.has(this)&&a[0] instanceof HTMLImageElement && a.length===5){
  pending.delete(this)
  window.positions.push({x:a[1],y:a[2],span:a[3],labels:{}})
 }
 return renderImage.apply(this,a)
}
api.fillText=function(...a){
 if(this.canvas.closest('.stage')&&/^(S|T|START|TOP|#[0-9]+)$/.test(a[0])&&window.positions.length){
   window.positions.at(-1).labels[a[0]]=[a[1],a[2]]
 }
 return renderText.apply(this,a)
}
"""


def run(engine):
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page.add_init_script(LOG_LABELS)

    def btn(title):
        return page.get_by_role("button", name=title, exact=True)

    try:
        page.goto(URL)
        page.wait_for_selector(".move")
        btn(REWIND).tap()
        btn("跟随动作").tap()
        btn(SPEED).tap()
        page.locator(".speed-menu button").last.tap()
        page.wait_for_timeout(850)
        btn("播放").tap()
        page.evaluate("window.positions.splice(0);void 0")
        btn("重新播放").wait_for(timeout=25500)
        sequence = page.evaluate("window.positions")
        assert len(sequence) > 60, len(sequence)
        seen = Counter()
        errors = []
        for prev, frame in zip(sequence, sequence[1:]):
            if abs(prev["span"] - frame["span"]) > 0.001:
                continue
            for name, (x, y) in frame["labels"].items():
                if name not in prev["labels"]:
                    continue
                seen[name] += 1
                dx = x - prev["labels"][name][0] + prev["x"] - frame["x"]
                dy = y - prev["labels"][name][1] + prev["y"] - frame["y"]
                if hypot(dx, dy) > 3:
                    errors.append((name, round(dx), round(dy)))
        print(
            engine.name,
            "frames",
            len(sequence),
            "label intervals",
            sum(seen.values()),
            "jump count",
            len(errors),
            "examples",
            errors[:5],
            flush=True,
        )
        assert seen["START"] > 15 and seen["TOP"] > 15 and sum(seen.values()) > len(sequence) * 0.65, (
            seen
        )
        assert not errors
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            run(engine)
