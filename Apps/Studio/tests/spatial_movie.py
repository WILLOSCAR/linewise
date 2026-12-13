"""Start with a photo and take a full spatial movie through the actual local encoder."""

import os, sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from playback import ROOT, URL
from orbit import OUT


def record(engine, photo):
    options = (
        {"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {}
    )
    browser = engine.launch(**options)
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2
    )
    page.set_default_timeout(16000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:115]))
    page.on(
        "console",
        lambda m: errors.append(m.text[:120])
        if m.type == "error" or "GL_INVALID" in m.text or "Shader" in m.text
        else None,
    )
    tag = engine.name + "-" + (photo.stem if photo else "warm") + "-orbit"
    at = page.locator

    def btn(name):
        return page.get_by_role("button", name=name, exact=True)

    def tap(name):
        btn(name).tap()

    try:
        page.goto(URL)
        if photo:
            with page.expect_file_chooser() as upload:
                tap("相册")
            upload.value.set_files(photo)
            expect(at('[title="已保存到本机"]')).to_be_visible(timeout=22000)
            expect(at(".wall-picker")).to_contain_text("我的岩墙")
        page.wait_for_selector(".move")
        page.wait_for_timeout(1200)
        title = at("h1").inner_text()
        total = int(at("[aria-label=预演进度]").get_attribute("max"))
        assert total > 0
        if at(".step-counter strong").inner_text() == "00":
            tap("下一步")
        page.wait_for_timeout(700)
        step = at(".step-counter strong").inner_text()
        print(tag, title, step, "of", total, flush=True)
        tap("3D 空间预演")
        canvas = at(".orbit-viewport canvas")
        expect(canvas).to_have_attribute("data-surface", "webgl")
        tap("自动环绕")
        page.wait_for_timeout(590)
        expect(btn("自动环绕")).to_have_attribute("aria-pressed", "true")
        page.screenshot(path=OUT / (tag + ".png"))
        tap("导出此视角")
        expect(page.get_by_role("dialog", name="导出空间预演")).to_be_visible()
        tap("生成视频")
        video = at("dialog video")
        expect(video).to_be_visible(timeout=85000)
        meta = video.evaluate("""async v=>{
          await v.play();v.pause()
          const samples=[]
          for(const t of [.03,.44,.95]){
            await new Promise(resolve=>{v.onseeked=resolve;v.currentTime=v.duration*t})
            const c=document.createElement('canvas').getContext('2d')
            c.drawImage(v,0,0,72,90)
            const rgba=c.getImageData(7,15,58,52).data
            let light=0
            for(let i=0;i<rgba.length;i+=4) if(rgba[i]+rgba[i+1]+rgba[i+2]>390) light++
            samples.push(light)
          }
          return [v.duration,v.videoWidth,v.videoHeight,samples,v.error?.message]
        }""")
        print(tag, "duration, size, nonempty bright pixels, errors", meta, flush=True)
        assert (
            1 < meta[0] < 90
            and meta[1:3] == [1080, 1350]
            and min(meta[3]) > 6
            and len(set(meta[3])) > 1
            and not meta[4]
        ), meta
        with page.expect_download() as save:
            at("dialog .primary").click()
        movie = OUT / (tag + Path(save.value.suggested_filename).suffix)
        save.value.save_as(movie)
        assert movie.stat().st_size > 60000
        tap("关闭")
        expect(canvas).to_have_attribute("data-surface", "webgl")
        expect(btn("自动环绕")).to_have_attribute("aria-pressed", "true")
        tap("关闭")
        expect(at("dialog")).to_have_count(0)
        expect(at(".step-counter strong")).to_have_text(step)
        expect(at("h1")).to_have_text(title)
        assert not errors, errors
        print(tag, "saved and resumed", movie.name, movie.stat().st_size, flush=True)
    finally:
        page.screenshot(path=OUT / (tag + "-done.png"))
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        photos = [Path(x).resolve() if x != "-" else None for x in sys.argv[1:]] or [
            ROOT / "assets/slate.jpg"
        ]
        for engine in os.getenv("BROWSERS", "chromium webkit").split():
            for photo in photos:
                record(getattr(pw, engine), photo)
