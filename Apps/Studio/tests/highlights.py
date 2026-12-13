"""Encode the actual paired interval on both engines and check its decoded duration."""

from pathlib import Path
import os, re
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(parents=True, exist_ok=True)
URL = os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())


def run(engine, full):
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page.set_default_timeout(18000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:160]))
    at = page.locator

    def tap(label):
        page.get_by_role("button", name=label, exact=True).tap()

    suffix = "-full" if full else ""

    def snap(key):
        page.wait_for_timeout(390)
        page.screenshot(path=OUT / (engine.name + "-" + key + suffix + ".png"))

    try:
        page.goto(URL)
        at(".step-counter").wait_for()
        tap("对比 Beta")
        snap("paired")
        tap("循环当前动作")
        tap("3 步")
        tap("暂停")
        tap("更多操作")
        tap("导出预演")
        duo = page.get_by_label("导出 A/B 叠加")
        part = page.get_by_label("仅导出循环片段", exact=False)
        expect(duo).to_be_checked()
        expect(part).to_be_checked()
        status = at("dialog p").first

        def duration():
            return int(re.search(r"约 (\d+) 秒", status.inner_text())[1])

        length = duration()
        assert 1 < length <= 10
        duo.uncheck()
        duo.check()
        part.uncheck()
        complete = duration()
        assert length < complete
        if not full:
            part.check()
        page.get_by_label("镜头跟随动作").check()
        snap("export")
        with page.expect_download() as image:
            tap("保存图片")
        image.value.save_as(OUT / (engine.name + "-pair" + suffix + ".png"))
        expected = duration()
        tap("生成视频")
        page.wait_for_function(
            "()=>{let v=document.querySelector('video');return v&&v.videoWidth>0&&isFinite(v.duration)}",
            timeout=55000,
        )
        w, h, seconds = at("dialog video").evaluate("v=>[v.videoWidth,v.videoHeight,v.duration]")
        print(
            engine.name,
            "pair",
            w,
            h,
            seconds,
            "expected",
            expected,
            "slice",
            length,
            "total",
            complete,
            flush=True,
        )
        assert (w, h) == (1080, 1350) and expected - 1.3 < seconds < expected + 0.8
        with page.expect_download() as movie:
            at("dialog .primary").tap()
        file = movie.value
        assert "-AB" in file.suggested_filename
        target = OUT / (engine.name + "-pair" + suffix + Path(file.suggested_filename).suffix)
        file.save_as(target)
        assert target.stat().st_size > 90000 and not errors, errors
        tap("关闭")
        expect(at(".compare-switch")).to_be_visible()
        expect(at(".loop-panel")).to_be_visible()
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        run(pw.chromium, False)
        run(pw.webkit, False)
        if os.getenv("PAIR_FULL"):
            run(pw.chromium, True)
