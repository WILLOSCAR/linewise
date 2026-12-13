"""Verify first-screen space and canvas labels in phone layouts using actual drawing calls."""

import os
from pathlib import Path
from button_names import REWIND
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
# Observe only strings rendered on the stage and their actual CSS-pixel
# positions. No image coordinates or predictions are supplied to the app.
READ_LABELS = """
const api=CanvasRenderingContext2D.prototype;
const paint=api.fillText, begin=api.setTransform;
window.drawn=[];
api.setTransform=function(...args){
  if (this.canvas.closest('.stage')) window.drawn=[];
  return begin.apply(this,args)
}
api.fillText=function(...args){
 if (this.canvas.closest('.stage') && /^(START|TOP|T|S|#[0-9]+)$/.test(args[0])){
   let [word,x,y]=args
   const last=window.drawn
   if(last.length>4) last.length=0
   last.push({word,x,y,width:this.measureText(word).width+8})
 }
 return paint.apply(this,args)
}
"""


def run(engine):
    b = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = b.new_page(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        device_scale_factor=1,
        reduced_motion="reduce",
    )
    failures = []

    def check(mode):
        tags = page.evaluate("window.drawn")
        if not tags:
            failures.append((w, h, mode, "no labels"))
        for i, tag in enumerate(tags):
            for other in tags[:i]:
                if (
                    abs(tag["x"] - other["x"]) < (tag["width"] + other["width"]) / 2
                    and abs(tag["y"] - other["y"]) < 19
                ):
                    failures.append((w, h, mode, "overlap", tag["word"], other["word"]))

    def tap(key):
        page.get_by_role("button", name=key, exact=True).tap()

    try:
        page.add_init_script(READ_LABELS)
        page.goto(URL)
        page.wait_for_selector(".move")
        for w, h in [
            (390, 844),
            (320, 667),
            (375, 720),
            (414, 896),
            (390, 780),
            (393, 852),
            (430, 932),
            (375, 667),
            (820, 1180),
        ]:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(180)
            tap(REWIND)
            tap("下一步")
            tap("下一步")
            tap("下一步")
            expect(page.locator(".step-counter strong")).to_have_text("03")
            visible = page.locator(".narrow-strip .poses button[aria-current=step]")
            rect = visible.bounding_box()
            assert rect
            space = round(h - rect["height"] - rect["y"])
            if space < h - page.locator("header").bounding_box()["y"]:
                failures.append((w, h, "strip cut", space))
            if page.evaluate("document.body.scrollWidth>innerWidth"):
                failures.append((w, h, "scroll"))
            check("03")
            page.screenshot(path=OUT / f"view-{engine.name}-{w}x{h}.png")
            tap("对比 Beta")
            expect(page.locator(".duo")).to_be_visible()
            page.wait_for_timeout(100)
            tip = visible.bounding_box()
            dock = page.locator("header").bounding_box()
            if not tip or tip["y"] + tip["height"] > dock["y"] + 1:
                failures.append(
                    (
                        w,
                        h,
                        "compare strip cut",
                        round(tip["y"] + tip["height"] - dock["y"]) if tip else "missing",
                    )
                )
            if w in (320, 390):
                page.screenshot(path=OUT / f"compare-{engine.name}-{w}x{h}.png")
            tap("结束对比")
            expect(page.get_by_role("button", name="记一次尝试", exact=True)).to_be_visible()
            if w in (320, 390, 430):
                tap("我的 Beta")
                page.wait_for_timeout(150)
                check("journal")
                tap("动作预演")
                page.wait_for_timeout(130)
            print(engine.name, w, h, "strip space", space, flush=True)
        for w, h in [(320, 667), (390, 844)]:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(130)
            tap(REWIND)
            total = page.locator(".move").count()
            for index in range(total):
                if index:
                    tap("下一步")
                expect(page.locator(".step-counter strong")).to_have_text(f"{index:02}")
                check(index)
                page.screenshot(path=OUT / f"walk-{engine.name}-{w}-{index:02}.png")
        print("issues", failures, flush=True)
        assert not failures
    finally:
        b.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in [pw.webkit, pw.chromium]:
            run(engine)
