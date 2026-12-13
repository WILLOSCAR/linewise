"""Rotate the actual app and exercise compact devices and synthetic CSS safe-area insets.

WebKit here is desktop WebKit with a mobile viewport. The injected CSS inset
values are a layout stress test, not proof of a device's sensor housing.
"""

from playwright.sync_api import expect, sync_playwright
import os
from navigation import URL, OUT

VIEWPORTS = [
    (390, 844, 47, 34, 0),
    (393, 852, 59, 34, 0),
    (430, 932, 59, 34, 0),
    (390, 664, 0, 0, 0),
    (375, 812, 44, 34, 0),
    (360, 640, 0, 0, 0),
    (320, 568, 20, 0, 0),
    (844, 390, 0, 21, 47),
    (812, 375, 0, 21, 44),
    (667, 375, 0, 0, 0),
    (568, 320, 0, 0, 0),
    (932, 430, 0, 21, 59),
    (768, 1024, 24, 20, 0),
    (1024, 768, 24, 20, 0),
    (1280, 720, 0, 0, 0),
]
MEASURE = """() => {
 const node=s=>document.querySelector(s)
 const box=s=>node(s).getBoundingClientRect()
 const diff=s=>node(s).scrollHeight-node(s).clientHeight
 const hit=s=>{
   const el=node(s),r=box(s)
   return r.width>0 && r.height>0 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
 }
 const info={
   overflow:Math.max(document.body.scrollWidth-innerWidth,
   ...['.transport','header','aside'].map(s=>node(s).scrollWidth-node(s).clientWidth)),
   width:box('.stage').width,height:box('.stage').height,stageTop:box('.stage').top,
   last:box('.viewer').bottom,dock:box('header').y,
   strip:box('.narrow-strip .poses button').bottom,scroll:diff('main'),
   play:hit('.play-group .play'),camera:hit('header .new'),
   menu:hit('.stage-top .layer-toggle'),
   attempt:hit('.study-button'),
   right:box('header .new').right,left:box('.wall-picker').left
 }
 return info
}"""


def check(pw):
    for engine in [pw.webkit, pw.chromium]:
        b = engine.launch(
            **(
                {"channel": os.environ.get("CHROME_CHANNEL", "chrome")}
                if engine.name == "chromium"
                else {}
            )
        )
        page = b.new_page(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
        )
        page.set_default_timeout(6000)
        page.set_default_navigation_timeout(25000)
        page.goto(URL)
        page.wait_for_selector(".move", timeout=20000)
        # Alter CSS variables only, leaving JS, layout and input routing intact.
        page.evaluate("window.initialStyles=document.querySelector('style').textContent;void 0")
        failures = []
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:135]))

        def btn(title):
            return page.get_by_role("button", name=title, exact=True)

        try:
            for w, h, top, bottom, side in VIEWPORTS:
                page.set_viewport_size({"width": w, "height": h})
                page.evaluate(
                    """env=>{document.querySelector('style').textContent=window.initialStyles.replace(/env\\(safe-area-inset-(top|bottom|left|right)\\)/g,(_,k)=>env[k]+'px')}""",
                    dict(top=top, bottom=bottom, left=side, right=side),
                )
                page.wait_for_timeout(245)
                name = f"{engine.name}-{w}x{h}"
                data = page.evaluate(MEASURE)
                page.screenshot(path=OUT / (name + "-layout.png"))
                issues = []
                if data["overflow"] > 1:
                    issues.append("overflow")
                if data["right"] > w - side + 1 or data["left"] < side - 1:
                    issues.append("notch")
                if data["last"] > h - bottom + 1:
                    issues.append("player cut")
                if data["height"] < 146:
                    issues.append("short")
                for item in ["play", "camera", "menu"]:
                    if not data[item]:
                        issues.append(item)
                if h > 660 and w < 841 and data["strip"] > data["dock"] + 1:
                    issues.append("strip")
                if h > w and data["stageTop"] < top - 1:
                    issues.append("top")
                if (h >= 640 and w < 841) or h < 531:
                    btn("3D 空间预演").tap()
                    dialog = page.locator("dialog.orbit")
                    expect(dialog).to_be_visible()
                    page.wait_for_timeout(350)
                    page.screenshot(path=OUT / (name + "-orbit.png"))
                    extra = dialog.evaluate("el=>el.scrollHeight-el.clientHeight")
                    if extra > 3:
                        issues.append("orbit cut")
                    page.keyboard.press("Escape")
                    expect(dialog).to_have_count(0)
                    page.locator("main").evaluate("el=>el.scrollTop=0")
                    page.wait_for_timeout(160)
                else:
                    extra = None
                print(
                    name,
                    [round(data[k]) for k in ["height", "stageTop", "last", "dock", "strip", "scroll"]],
                    "3d",
                    extra,
                    "issues",
                    issues,
                    flush=True,
                )
                if issues:
                    failures.append([name, issues])
            if errors:
                failures += errors
            print(engine.name, "problems", failures, flush=True)
            assert not failures, failures
        finally:
            b.close()


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        check(pw)
