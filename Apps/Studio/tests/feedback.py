"""Real touch events and first visible response on the file delivered to the user.
Numbers are input-to-frame diagnostics, not a field INP or device speed claim.
"""

import os
import json
from playwright.sync_api import expect, sync_playwright
from navigation import URL, OBSERVE, OUT
from wall_intent import READ, stage_points
from point_play import PHOTO

TRACE = """
// Sample only while interacting, with no simulation-clock overrides.
window.beginTrace = () => {
  window.probe = {frames:[], changes:0}
  const p = window.probe, q = s => document.querySelector(s)
  const canvas = q('.stage > canvas')
  const observer = new MutationObserver(r=>p.changes+=r.length)
  observer.observe(canvas,{attributes:true, attributeFilter:['width','height']})
  const t = ()=>performance.now()
  const down = e=>{
    if(!e.isTrusted || e.target!==canvas)return
    p.start=t()
    p.event=e.timeStamp
    const tick=()=>{
      const stage=canvas.parentElement
      const rect=stage.getBoundingClientRect()
      const now=t()
      if(q('.point-response b')&&p.mark==null)p.mark=now-p.start
      if(q('.stage.playing')&&p.play==null)p.play=now-p.start
      p.frames.push([+(now-p.start).toFixed(1),rect.height,canvas.height])
      if(now-p.start<865) requestAnimationFrame(tick)
      else {observer.disconnect();p.done=true}
    }
    requestAnimationFrame(tick)
  }
  document.addEventListener('pointerdown',down,{capture:true,once:true})
}
"""


def center(loc):
    b = loc.bounding_box()
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2


def run(browser, w, h, reduce=False):
    engine = browser.browser_type.name
    name = f"{engine}-{w}" + ("-reduce" if reduce else "")
    page = browser.new_page(
        viewport=dict(width=w, height=h),
        is_mobile=True,
        has_touch=True,
        device_scale_factor=2,
        reduced_motion="reduce" if reduce else "no-preference",
    )
    page.set_default_timeout(8800)
    page.set_default_navigation_timeout(25000)
    page.add_init_script(OBSERVE + TRACE)
    at = page.locator
    btn = lambda n: page.get_by_role("button", name=n, exact=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:160]))
    cdp = page.context.new_cdp_session(page) if engine == "chromium" else None

    def touch(kind, *pairs):
        points = [dict(id=i, x=x, y=y, radiusX=5, radiusY=5) for i, (x, y) in enumerate(pairs)]
        cdp.send("Input.dispatchTouchEvent", {"type": "touch" + kind, "touchPoints": points})

    def line():
        expect(at(".stored")).to_be_visible()
        wall = page.evaluate(READ)
        return next(l for l in wall["lines"] if l["id"] == wall["current"])

    try:
        page.goto(URL, wait_until="commit")
        with page.expect_file_chooser() as photo:
            btn("相册").tap()
        photo.value.set_files(PHOTO)
        expect(at(".stage.finding")).to_be_visible(timeout=22000)
        page.wait_for_timeout(740)
        wall = page.evaluate(READ)
        a, b, _ = stage_points(page, wall)
        if cdp and not reduce:
            touch("Start", a[1:3])
            page.wait_for_timeout(360)
            touch("Move", b[1:3])
            expect(at(".point-response")).to_contain_text(b[-2])
            expect(at(".point-response")).to_contain_text("松开")
            touch("Cancel")
            expect(at(".point-response")).to_have_count(0)
            expect(at(".stage.finding")).to_be_visible()
            expect(at("h1")).to_have_text(a[-2])
        page.evaluate("window.beginTrace()")
        page.touchscreen.tap(*b[1:3])
        page.wait_for_timeout(1050)
        probe = page.evaluate("window.probe")
        assert probe.get("done"), probe
        (OUT / (name + "-feedback.json")).write_text(json.dumps(probe))
        expect(at("h1")).to_have_text(b[-2], timeout=900)
        expect(btn("暂停")).to_be_visible(timeout=900)
        heights = [f[1] for f in probe["frames"]]
        step = max(abs(x - y) for x, y in zip(heights, heights[1:]))
        span = heights[0] - heights[-1]
        print(
            name,
            "mark %.1fms play %.1fms delta %.1fpx max-change %.1fpx levels %s backing changes %s"
            % (probe["mark"], probe["play"], span, step, len(set(heights)), probe["changes"]),
            flush=True,
        )
        assert probe["mark"] < 200 and probe["play"] > 0
        assert probe["changes"] <= 4
        if span > 45 and not reduce:
            assert len(set(heights)) >= 4 and step < span * 0.78
        if reduce:
            assert len(set(heights)) <= 2
        assert (
            max(
                abs(at(".stage").bounding_box()[k] - at(".stage > canvas").bounding_box()[k])
                for k in ["height", "width"]
            )
            < 0.51
        )
        btn("暂停").tap()
        expect(at(".counts")).to_contain_text("0 次尝试")
        if cdp and not reduce:
            btn("下一步").tap()
            page.wait_for_timeout(420)
            step = int(at(".step-counter strong").text_content())
            trigger = at(".tabs").get_by_role("button", name="我的 Beta", exact=True)
            tip = at(".cue-rail")
            start = center(trigger)
            before = line()["beta"]
            for action in ["Cancel", "End"]:
                touch("Start", start)
                touch("Move", (start[0], start[1] - 17))
                expect(tip).to_be_visible(timeout=1100)
                page.wait_for_timeout(235)
                end = center(tip.get_by_role("button", name="转髋", exact=True))
                touch("Move", end)
                expect(at(".cue-rail .aiming")).to_have_text("转髋")
                touch(action)
                expect(tip).to_have_count(0)
                expect(at("main.play")).to_be_visible()
                if action == "Cancel":
                    assert line()["beta"] == before
                else:
                    expect(at(".toast")).to_contain_text("转髋")
                    assert line()["beta"].count("转髋") == 1 and f"第 {step} 步" in line()["beta"]
            expect(at(".counts")).to_contain_text("0 次尝试")
            at(".toast button").tap()
            assert line()["beta"] == before
            print(name, "touch sweep cancel, upward note cancellation, save, undo OK")
        assert not errors, errors
    except Exception:
        page.screenshot(path=OUT / f"{name}-feedback-error.png")
        raise
    finally:
        page.context.close()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            b = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                for values in [(390, 844), (375, 667), (390, 844, True)]:
                    run(b, *values)
            finally:
                b.close()
