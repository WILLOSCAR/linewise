"""A single real contact both chooses and starts a route. No prerecorded detections."""

import os
from pathlib import Path

from experience import streamed
from navigation import OBSERVE, OUT, ROOT
from playwright.sync_api import sync_playwright, expect

PHOTO = Path(os.getenv("TRIAL_PHOTO", ROOT / "assets/quartz.jpg")).resolve(strict=True)
TAPS = """
window.eventsSeen=[]
window.exposure=[]
window.watchStage=()=>{
  const sample=()=>{
    const s=document.querySelector('.stage')
    if(s&&!document.querySelector('.loading'))window.exposure.push(s.getBoundingClientRect().height)
    if(window.exposure.length<90)requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
}
document.addEventListener('pointerdown',e=>{
  if(e.isTrusted) eventsSeen.push(e.target.closest('button')?.getAttribute('aria-label')||e.target.nodeName)
},true)
"""


def run(browser, early, width=390, height=844):
    name = browser.browser_type.name
    with streamed() as (url, release, premature):
        pg = browser.new_page(
            viewport={"width": width, "height": height},
            is_mobile=width < 840,
            has_touch=True,
            device_scale_factor=2,
            reduced_motion="reduce" if width == 320 else "no-preference",
        )
        pg.set_default_timeout(18000)
        pg.add_init_script(OBSERVE + ";" + TAPS)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)[:100]))
        pg.on(
            "request",
            lambda r: errors.append("unexpected HTTP")
            if r.url.startswith(("http:", "https:")) and r.url != url
            else None,
        )
        try:
            pg.goto(url, wait_until="commit")
            at = pg.locator

            def btn(label):
                return pg.get_by_role("button", name=label, exact=True)

            with pg.expect_file_chooser() as picker:
                btn("相册").tap()
            picker.value.set_files(PHOTO)
            expect(at(".scan-tag")).to_have_text("我的岩墙")
            expect(at(".read-photo img")).to_be_visible()
            at('.read-photo img[src^="data:"]').evaluate("img=>img.decode()")
            img_width, img_height = at(".read-photo img").evaluate("i=>[i.naturalWidth,i.naturalHeight]")
            if early:
                chosen, u, v = early
                x, y = at(".read-photo img").evaluate(
                    """(img,[x,y])=>{
                 const box=img.getBoundingClientRect(),w=img.naturalWidth,h=img.naturalHeight
                 const k=Math.min(box.width/w,box.height/h)
                 return [box.left+box.width/2+(x-.5)*k*w,box.top+box.height/2+(y-.5)*k*h]
                }""",
                    [u, v],
                )
                pg.touchscreen.tap(x, y)
                expect(at(".read-photo .scan-anchor")).to_be_visible(timeout=1500)
                assert not premature.is_set()
                # WebKit's font readiness promise waits for the withheld HTML tail.
                # Don't wait for that promise until the scan itself can proceed.
                if name == "chromium":
                    pg.screenshot(path=OUT / f"{name}-{width}-scan-target.png")
                pg.evaluate("window.watchStage()")
                release.set()
            else:
                release.set()
                expect(at(".wall-picker")).to_have_text("我的岩墙")
                expect(at(".loading")).to_have_count(0)
                expect(at(".stage.finding")).to_be_visible(timeout=2500)
                pg.wait_for_timeout(840)
                # Read the stored output of this exact inference. Choose a large,
                # uniquely owned off-line hold only to locate the finger in the test.
                expect(at(".stored")).to_be_visible()
                packet = pg.evaluate("""async()=>{
                  const db=await new Promise((ok,bad)=>{const req=indexedDB.open('linewise-studio');req.onsuccess=()=>ok(req.result);req.onerror=bad})
                  const rows=await new Promise((ok,bad)=>{const q=db.transaction('walls').objectStore('walls').getAll();q.onsuccess=()=>ok(q.result);q.onerror=bad})
                  db.close()
                  const {image,...wall}=rows[0]
                  return wall
                }""")
                index = {p["id"]: p for p in packet["holds"]}
                l, t, w, h = pg.evaluate("window.photo")
                root = at(".stage canvas").bounding_box()
                assert (
                    l >= -1 and t >= -1 and w + l <= root["width"] + 1 and h + t <= root["height"] + 1
                ), (l, t, w, h, root)
                candidates = []
                for route in packet["lines"]:
                    if route["id"] == packet["current"] or len(route["ids"]) < 4:
                        continue
                    for key in route["ids"]:
                        if sum(key in r["ids"] for r in packet["lines"]) != 1:
                            continue
                        grip = index[key]
                        u, v = grip["x"] / packet["width"], grip["y"] / packet["height"]
                        x, y = root["x"] + l + w * u, root["y"] + t + h * v
                        hit = pg.evaluate(
                            "([x,y])=>document.elementFromPoint(x,y)?.matches('.stage canvas')", [x, y]
                        )
                        if hit:
                            candidates.append((grip["radius"], (route["title"], u, v), x, y))
                assert candidates, "need a multi-line test photograph"
                _, target, x, y = max(candidates)
                chosen = target[0]
                pg.screenshot(path=OUT / f"{name}-{width}-point-ready.png")
                pg.evaluate("window.watchStage()")
                pg.touchscreen.tap(x, y)
            expect(at("h1")).to_have_text(chosen)
            expect(btn("暂停")).to_be_visible()
            slider = at('input[aria-label="预演进度"]')
            for _ in range(100):
                if float(slider.input_value()) > 0.55:
                    break
                pg.wait_for_timeout(30)
            assert float(slider.input_value()) > 0.55
            levels = pg.evaluate("window.exposure")
            if width == 390 and img_height > img_width:
                assert len(set(levels)) >= 4 and levels[0] - levels[-1] > 65, levels[:24]
            assert len(pg.evaluate("window.eventsSeen")) == 2, pg.evaluate("window.eventsSeen")
            expect(at(".counts")).to_contain_text("0 次尝试")
            pg.screenshot(path=OUT / f"{name}-{width}-point-playing.png")
            btn("暂停").tap()
            expect(at(".stage.finding")).to_have_count(0)
            assert not errors, errors
            print(
                name,
                width,
                "early" if early else "ready",
                chosen,
                "2 presses",
                slider.input_value(),
                flush=True,
            )
            return early or target
        finally:
            release.set()
            pg.context.close()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                target = run(b, None)
                run(b, target)
                if os.getenv("POINT_ALL"):
                    for w, h in [(320, 568), (1440, 900)]:
                        target = run(b, None, w, h)
                        run(b, target, w, h)
            finally:
                b.close()
