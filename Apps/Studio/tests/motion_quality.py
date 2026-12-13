"""CPU stress and motion budget on the real player, without a debug API."""

import json
import os
from math import ceil
from pathlib import Path
from button_names import REWIND
from playwright.sync_api import expect, sync_playwright
from playback import SAMPLE, ROOT, URL

OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(parents=True, exist_ok=True)


# Capture document layout and long tasks separately. Use only real paint
# calls advancing the playhead for the intervals, never an idle RAF loop.
def run():
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel=os.getenv("CHROME_CHANNEL", "chrome"))
        page = b.new_page(
            viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=3
        )
        page.set_default_timeout(11500)
        cdp = page.context.new_cdp_session(page)
        errors = []
        metrics = []
        page.on("pageerror", lambda e: errors.append(str(e)[:118]))
        button = lambda name: page.get_by_role("button", name=name, exact=True)
        at = page.locator

        def test(label, rate):
            if button(REWIND).is_enabled():
                button(REWIND).tap()
            page.wait_for_timeout(620)
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
            page.evaluate("""()=>{
     const root=document.querySelector('.stage')
     const s=window.metrics={long:[],resize:0}
     window.tasks=new PerformanceObserver(list=>list.getEntries().forEach(e=>s.long.push(Math.round(e.duration))))
     window.tasks.observe({type:'longtask'})
     window.resize=new ResizeObserver(()=>s.resize++)
     window.resize.observe(root)
    }""")
            button("播放").tap()
            frames = page.evaluate(SAMPLE, 3500)
            summary = page.evaluate("""()=>{window.tasks.disconnect();window.resize.disconnect();
     const canvas=document.querySelector('.stage canvas')
     return {...metrics,width:canvas.width,height:canvas.height}}""")
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
            if button("暂停").count():
                button("暂停").tap()
            assert len(frames) > 16 and not errors, errors
            dt = [b[0] - a[0] for a, b in zip(frames, frames[1:])]
            span = frames[-1][0] - frames[0][0]
            assert all(b[1] > a[1] for a, b in zip(frames, frames[1:])), frames[:8]
            s = sorted(dt)
            row = dict(
                mode=label,
                rate=rate,
                painted=len(frames),
                span=round(span),
                fps=round(1000 * len(dt) / span, 2),
                p50=round(s[len(dt) // 2], 2),
                p95=round(s[ceil(len(dt) * 0.95) - 1], 2),
                peak=round(max(s), 2),
                over25=sum(n > 25 for n in dt),
                **summary,
            )
            print(row, flush=True)
            assert summary["resize"] == 1, ("unstable viewer", row)
            metrics.append(row)
            page.screenshot(path=OUT / f"stress-{label}-{rate}.png")

        try:
            page.goto(URL)
            page.wait_for_selector(".move", timeout=21000)
            button("图层").tap()
            if button("镜头跟随").get_attribute("aria-pressed") != "true":
                button("镜头跟随").tap()
            button("图层").tap()
            for rate in (1, 4):
                test("follow", rate)
            button("对比 Beta").tap()
            expect(at(".duo")).to_be_visible()
            for rate in (1, 4):
                test("pair", rate)
            button("结束对比").tap()
            at(".wall-picker").tap()
            at(".samples button").last.tap()
            expect(at(".wall-picker")).to_contain_text("密集仰角", timeout=20000)
            expect(at(".loading")).to_have_count(0)
            button("图层").tap()
            for n in ["上一姿势", "下一姿势", "其他线路", "岩点编号"]:
                if button(n).get_attribute("aria-pressed") != "true":
                    button(n).tap()
            button("图层").tap()
            for rate in (1, 4):
                test("dense", rate)
            assert not errors, errors
        finally:
            (OUT / "motion_quality.json").write_text(json.dumps(metrics, indent=2))
            b.close()


if __name__ == "__main__":
    run()
