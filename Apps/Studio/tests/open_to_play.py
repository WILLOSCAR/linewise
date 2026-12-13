"""Two real touches on a fresh page. No held network responses or recorded model output.

Coordinates are human-readable landmarks in the source photos, specified as
fractions of image width and height. They do not depend on a current prediction.
This measures software latency with an automated picker, not human task time.
"""

from pathlib import Path
import json
import os
import sys

from playback import ROOT, URL
from playwright.sync_api import sync_playwright, expect

# The largest coloured holds, well away from overlaid controls. The landscape
# photo opens red by default and the training-board photo opens yellow.
TARGETS = {
    "quartz": (0.172, 0.476, "粉色线路"),
    "bh-0789": (0.306, 0.419, "绿色线路"),
    "bh-phone-161": (0.294, 0.530, "绿色线路"),
}
TIMING = """
{
 const m = window.timing = {presses:[]}
 const now = ()=>Math.round(performance.now())
 const q = s=>document.querySelector(s)
 addEventListener('pointerdown',e=>{
    if (!e.isTrusted) return
    const el=e.target
    const button=el.closest('button')
    m.presses.push([now(),button ? button.innerText || button.getAttribute("aria-label") :
                      el.closest(".aim-scan") ? 'scan' : 'other'])
 },true)
 addEventListener('change',e=>{
    if(e.target.type==='file')m.input=now()
 },true)
 function sample(){
    if (!m.entry && q('header .album:not([disabled])'))m.entry=now()
    if (m.input){
      if(q('.scan-anchor'))m.feedback??=now()
      if(q(".stage.playing")&&!q('.loading')){
        m.play??=now()
        const v=q('input[aria-label="预演进度"]').valueAsNumber
        if(v>0)m.moved??=now()
        if(v>1)m.second=now()
      }
    }
    if(!m.second)requestAnimationFrame(sample)
 }
 requestAnimationFrame(sample)
}
"""
POINT = """(img,[u,v])=>{
    const r=img.getBoundingClientRect(),w=img.naturalWidth,h=img.naturalHeight
    const s=Math.min(r.width/w,r.height/h)
    return [r.left+r.width/2+(u-.5)*w*s,r.top+r.height/2+(v-.5)*h*s]
}"""


def run(browser, path, entry):
    u, v, route = TARGETS[path.stem]
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True, is_mobile=True
    )
    errors = []
    try:
        page.set_default_timeout(20000)
        page.on("pageerror", lambda err: errors.append(str(err)[:155]))
        page.on(
            "request",
            lambda r: errors.append(r.url[:55])
            if r.url.startswith(("http:", "https:")) and r.url != URL
            else None,
        )
        page.add_init_script(TIMING)
        page.goto(URL, wait_until="commit")
        with page.expect_file_chooser() as upload:
            page.get_by_role("button", name=entry, exact=True).tap()
        assert upload.value.element.get_attribute("capture") == (
            "environment" if entry == "拍摄" else None
        )
        upload.value.set_files(path)
        # A scan first mounts an empty preview while the picker decodes
        # the file. Wait for the real photo to be assigned before decode().
        image = page.locator('.aim-scan .read-photo img[src^="data:"]')
        image.evaluate("img=>img.decode()")
        x, y = image.evaluate(POINT, [u, v])
        page.touchscreen.tap(x, y)
        expect(page.locator("h1")).to_have_text(route)
        page.wait_for_function("()=>!!window.timing.second")
        t = page.evaluate("window.timing")
        expect(page.locator(".counts")).to_contain_text("0 次尝试")
        assert not errors, errors
        assert len(t["presses"]) == 2 and t["presses"][1][1] == "scan", t
        assert t["feedback"] <= t["play"] < t["second"] and t["moved"] > t["input"], t
        print(
            json.dumps(
                dict(
                    engine=browser.browser_type.name,
                    photo=path.stem,
                    route=route,
                    entry=entry,
                    presses=len(t["presses"]),
                    ready=t["entry"],
                    change=t["input"],
                    touch_to_marker=t["feedback"] - t["presses"][1][0],
                    change_to_play=t["play"] - t["input"],
                    change_to_motion=t["moved"] - t["input"],
                    navigation_to_motion=t["moved"],
                    navigation_to_second=t["second"],
                ),
                ensure_ascii=False,
            ),
            flush=True,
        )
    finally:
        page.context.close()


if __name__ == "__main__":
    paths = [Path(x).resolve(strict=True) for x in sys.argv[1:]] or [ROOT / "assets/quartz.jpg"]
    with sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                for path in paths:
                    for entry in ["相册", "拍摄"]:
                        run(b, path, entry)
            finally:
                b.close()
