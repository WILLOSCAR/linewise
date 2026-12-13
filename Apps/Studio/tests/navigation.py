"""Real tab navigation, sheet drag/cancel, history, carry-over and shared photo transitions."""

import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch" / "previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
OBSERVE = """
const api=CanvasRenderingContext2D.prototype, paint=api.drawImage;
window.framesSeen=[];
api.drawImage=function(...args){
 if(this.canvas.closest('.stage') && args[0] instanceof HTMLImageElement && args.length===5){
   window.photo=args.slice(1);
   if(!window.framesSeen.length||window.framesSeen.at(-1)[2]!==window.photo[2]) window.framesSeen.push(window.photo);
 }
 return paint.apply(this,args)
}
window.shared=0;
if(document.startViewTransition){
 const orig=document.startViewTransition.bind(document)
 document.startViewTransition=function(...args){const v=orig(...args);
 v.ready.then(()=>{window.shared+=document.getAnimations().some(a=>a.animationName?.includes('linewise-photo'))?1:0},()=>{});return v}
}
"""


def run(engine, reduce=False):
    name = engine.name + ("-reduced" if reduce else "")
    b = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = b.new_page(
        viewport={"width": 390, "height": 844},
        device_scale_factor=1,
        is_mobile=True,
        has_touch=True,
        reduced_motion="reduce" if reduce else "no-preference",
    )
    page.set_default_timeout(6000)
    page.set_default_navigation_timeout(25000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:120]))
    page.add_init_script(OBSERVE)
    at = page.locator
    btn = lambda n: page.get_by_role("button", name=n, exact=True)
    tap = lambda n: btn(n).tap()

    def back():
        page.wait_for_timeout(120)
        page.evaluate("history.back()")
        page.wait_for_timeout(390)

    def grab(distance, release=True):
        handle = at("dialog .sheet-grab").bounding_box()
        x, y = handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x, y + distance, steps=9)
        page.wait_for_timeout(85)
        assert abs(at("dialog .sheet-grab").bounding_box()["y"] - handle["y"] - distance) < 2
        if release:
            page.mouse.up()

    def check_zoom(previous):
        now = page.evaluate("window.photo")
        assert max(abs(a - b) for a, b in zip(now, previous)) < 1.5, (now, previous)

    try:
        page.goto(URL)
        page.wait_for_selector(".move", timeout=18000)
        page.wait_for_timeout(1050)
        expect(btn("读线")).to_have_attribute("aria-current", "page", timeout=1400)
        assert btn("读线").bounding_box()["y"] > 770
        tap("保存岩墙")
        expect(at('[title="已保存到本机"]')).to_be_visible()
        tap("下一步")
        step = at(".step-counter strong").inner_text()
        page.wait_for_timeout(560)
        at(".wall-picker").tap()
        expect(page.get_by_role("dialog", name="添加岩墙")).to_be_visible()
        page.wait_for_timeout(400)
        resting = at("dialog").bounding_box()
        grab(52)
        page.wait_for_timeout(390)
        assert abs(at("dialog").bounding_box()["y"] - resting["y"]) < 1
        grab(172, False)
        page.screenshot(path=OUT / f"{name}-pull.png")
        page.mouse.up()
        expect(at("dialog")).to_have_count(0)
        print(name, "pull and rebound", flush=True)
        at(".wall-picker").tap()
        page.wait_for_timeout(400)
        back()
        expect(at("dialog")).to_have_count(0)
        expect(at(".move").first).to_be_attached()
        tap("图层")
        tap("岩点编号")
        page.keyboard.press("Escape")
        expect(at(".layer-menu")).to_have_count(0)
        photo = page.evaluate("window.framesSeen=[];window.photo")
        # Tap empty wall near the centre. The point must stay fixed through zoom.
        box = at(".stage canvas").bounding_box()
        x, y = box["x"] + box["width"] * 0.69, box["y"] + box["height"] * 0.58
        for i in range(2):
            page.touchscreen.tap(x, y)
            page.wait_for_timeout(62)
        page.wait_for_timeout(460)
        larger, n = page.evaluate("[window.photo,window.framesSeen.length]")
        print(name, "double tap", photo, larger, n, flush=True)
        assert larger[2] / photo[2] > 1.9
        assert n <= 2 if reduce else n >= 4, n
        for i, tapAt in [(0, x - box["x"]), (1, y - box["y"])]:
            assert abs((tapAt - photo[i]) * (larger[2] / photo[2]) + larger[i] - tapAt) < 3
        expect(at(".step-counter strong")).to_have_text(step)
        tap("线路库")
        expect(btn("线路库")).to_have_attribute("aria-current", "page")
        assert btn("线路库").bounding_box()["y"] > 770, "a short shelf moved bottom navigation"
        tap("在攻")
        assert btn("线路库").bounding_box()["y"] > 770
        tap("读线")
        page.wait_for_timeout(570)
        check_zoom(larger)
        tap("图层")
        expect(btn("岩点编号")).to_have_attribute("aria-pressed", "true")
        back()
        expect(at(".layer-menu")).to_have_count(0)
        tap("线路库")
        expect(btn("在攻")).to_have_attribute("aria-pressed", "true")
        tap("全部")
        page.wait_for_timeout(460)
        page.screenshot(path=OUT / f"{name}-library.png")
        at(".tile").first.tap()
        page.wait_for_timeout(610)
        check_zoom(larger)
        expect(at(".step-counter strong")).to_have_text(step)
        shared = page.evaluate("window.shared")
        if page.evaluate("!!document.startViewTransition"):
            assert shared == 0 if reduce else shared > 0, shared
        print(name, "resume tab + shared", shared, flush=True)
        back()
        expect(at(".library")).to_be_visible()
        back()
        expect(at(".stage")).to_be_visible()
        check_zoom(larger)
        tap("适应窗口")
        page.wait_for_timeout(490)
        check_zoom(photo)
        tap("我的 Beta")
        note = at("textarea")
        note.fill("回去也能记住")
        # A hardware/browser Back can happen without blur or debounce.
        page.evaluate("history.back()")
        expect(at(".mobile-cue")).to_be_visible()
        tap("我的 Beta")
        expect(note).to_have_value("回去也能记住")
        back()
        expect(at(".mobile-cue")).to_be_visible()
        tap("框选精读")
        expect(at(".stage.cropping")).to_be_visible()
        page.keyboard.press("Escape")
        expect(at(".stage.cropping")).to_have_count(0)
        assert not errors, errors
        print(name, "browser and keyboard back", flush=True)
    finally:
        page.screenshot(path=OUT / f"{name}-navigation.png")
        b.close()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as p:
        for e in [p.webkit, p.chromium]:
            run(e)
        run(p.chromium, True)
