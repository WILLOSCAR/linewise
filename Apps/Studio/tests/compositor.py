"""Chrome frame presentation trace for a paired 2D follow shot or 3D automatic orbit.

The interval between presentation notifications is a headless-browser proxy.
Run in isolation. This is not a measurement of an iPhone display or its GPU.
"""

from collections import Counter
from math import ceil
from statistics import median
import json, os
from playwright.sync_api import sync_playwright
from playback import URL


def run(engine, orbit, rate):
    browser = engine.launch(channel=os.getenv("CHROME_CHANNEL", "chrome"))
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, device_scale_factor=3, has_touch=True, is_mobile=True
    )
    cdp = page.context.new_cdp_session(page)

    def tap(title):
        page.get_by_role("button", name=title, exact=True).tap()

    try:
        page.goto(URL)
        page.wait_for_selector(".move")
        if orbit:
            tap("3D 空间预演")
            tap("自动环绕")
            scope = "dialog"
        else:
            tap("对比 Beta")
            tap("图层")
            tap("镜头跟随")
            tap("图层")
            scope = "main"
        page.wait_for_timeout(730)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
        done = []
        cdp.on("Tracing.tracingComplete", lambda event: done.append(event))
        cdp.send(
            "Tracing.start",
            {
                "transferMode": "ReturnAsStream",
                "categories": "devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing,cc,viz,benchmark",
            },
        )
        slider = page.locator(scope + ' input[aria-label="预演进度"]')
        start = float(slider.input_value())
        tap("播放")
        page.evaluate("performance.mark('testedStart')")
        page.wait_for_timeout(3750)
        page.evaluate("performance.mark('testedFinish')")
        cdp.send("Tracing.end")
        delta = float(slider.input_value()) - start
        assert delta > 1, ("stalled player", delta)
        for _ in range(400):
            if done:
                break
            page.wait_for_timeout(50)
        assert done, "missing Chrome trace"
        stream = done[0]["stream"]
        parts = []
        while True:
            chunk = cdp.send("IO.read", {"handle": stream})
            parts.append(chunk["data"])
            if chunk["eof"]:
                break
        cdp.send("IO.close", {"handle": stream})
    finally:
        browser.close()
    data = json.loads("".join(parts))["traceEvents"]
    a, b = [next(e["ts"] for e in data if e["name"] == s) for s in ["testedStart", "testedFinish"]]
    events = [e for e in data if a < e["ts"] < b]
    names = Counter(e["name"] for e in events)
    frames = sorted(
        set(
            e["ts"]
            for e in events
            if e["name"] == "AnimationFrame::Presentation" and e["ph"] not in ("E", "e", "F")
        )
    )
    assert len(frames) > 35, "missing presentation events"
    dt = sorted((t - s) / 1000 for s, t in zip(frames, frames[1:]))
    print(
        json.dumps(
            dict(
                view="orbit" if orbit else "pair",
                throttle=rate,
                elapsed=round((b - a) / 1e6, 3),
                advanced=round(delta, 2),
                presented=len(frames),
                fps=round(1e6 * len(dt) / (frames[-1] - frames[0]), 2),
                p50=round(median(dt), 2),
                p95=round(dt[ceil(len(dt) * 0.95) - 1], 2),
                peak=round(max(dt), 2),
                over25=sum(x > 25 for x in dt),
                dropped_events=names["DroppedFrame"],
            )
        ),
        flush=True,
    )


if __name__ == "__main__":
    with sync_playwright() as pw:
        for orbit in [False, True]:
            for rate in (1, 4):
                run(pw.chromium, orbit, rate)
