"""Operate the live spatial player and decode an actual spatial clip."""

from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
from playback import URL, ROOT, SAMPLE

OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
OUT.mkdir(parents=True, exist_ok=True)


def run(engine, width=390, wire=False, export=True):
    b = engine.launch(
        **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    height = {390: 844, 320: 667, 1280: 838}[width]
    tag = engine.name + str(width) + ("-wire" if wire else "")
    p = b.new_page(
        viewport={"width": width, "height": height},
        has_touch=width < 600,
        is_mobile=width < 600,
        device_scale_factor=2 if width == 390 else 1,
        reduced_motion="reduce" if wire else "no-preference",
    )
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)[:126]))
    p.on(
        "console",
        lambda e: errors.append(e.text[:120])
        if e.type == "error" or "Shader" in e.text or "GL_INVALID" in e.text
        else None,
    )
    if wire:
        p.add_init_script(
            """const native=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...a){if(a[0].startsWith('webgl'))return null;return native.apply(this,a)}"""
        )
    btn = lambda n: p.get_by_role("button", name=n, exact=True)
    at = p.locator

    def click(n):
        if width < 600:
            btn(n).tap()
        else:
            btn(n).click()

    def snap(n):
        p.wait_for_timeout(440)
        p.screenshot(path=OUT / f"{tag}-3d-{n}.png")

    try:
        p.goto(URL)
        p.wait_for_selector(".move", timeout=16000)
        expect(btn("3D 空间预演")).to_be_visible(timeout=1900)
        start = at(".step-counter strong").inner_text()
        click("3D 空间预演")
        canvas = at(".orbit-viewport canvas")
        expect(canvas).to_have_attribute("data-surface", "wire" if wire else "webgl")
        p.wait_for_timeout(630)
        assert not errors, errors
        check = at("dialog.orbit").evaluate(
            """d=>[d.scrollHeight-d.clientHeight,d.scrollWidth-d.clientWidth]"""
        )
        assert max(check) < 4, check
        counter = at("dialog .step-counter strong")
        expect(counter).to_have_text(start)
        snap("initial")
        box = canvas.bounding_box()
        x, y = box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.47
        before = at(".orbit-yaw").inner_text()
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + 116, y - 35, steps=12)
        p.mouse.up()
        expect(at(".orbit-yaw")).not_to_have_text(before)
        snap("turn")
        click("正面")
        expect(at(".orbit-yaw")).to_have_text("0°")
        click("左侧")
        click("切换网格")
        expect(btn("切换网格")).to_have_attribute("aria-pressed", "true")
        click("下一步")
        expect(counter).to_have_text(f"{int(start) + 1:02}")
        p.wait_for_timeout(630)
        snap("side")
        click("自动环绕")
        click("播放")
        frames = p.evaluate(
            SAMPLE.replace("clearRect", "fillRect" if wire else "drawImage")
            .replace("document.querySelector('input", "document.querySelector('dialog input")
            .replace(
                "document.querySelector('.stage canvas')", "document.querySelector('dialog canvas')"
            ),
            2400,
        )
        click("暂停")
        assert len(frames) > 20, frames[:10]
        rate = 1000 * (len(frames) - 1) / (frames[-1][0] - frames[0][0])
        print(
            tag, "turn, side, grid, step, orbit playback", round(rate, 2), "redraws/s", check, flush=True
        )
        click("还原视角")
        if export:
            click("循环当前动作")
            click("3 步")
            click("暂停")
            click("自动环绕")
            click("导出此视角")
            expect(p.get_by_role("dialog", name="导出空间预演")).to_be_visible()
            with p.expect_download() as capture:
                click("保存图片")
            capture.value.save_as(OUT / f"{tag}-angle.png")
            click("生成视频")
            video = at("dialog video")
            expect(video).to_be_visible(timeout=27000)
            metadata = video.evaluate(
                "async v=>{await v.play();v.pause();return [v.duration,v.videoWidth,v.videoHeight]}"
            )
            print(tag, "clip", metadata, flush=True)
            assert 1.5 < metadata[0] < 12 and metadata[1:] == [1080, 1350]
            save = p.get_by_role("button", name="保存 MP4").or_(
                p.get_by_role("button", name="保存 WEBM")
            )
            with p.expect_download() as event:
                save.click()
            download = event.value
            download.save_as(OUT / (tag + "-angle" + Path(download.suggested_filename).suffix))
            click("关闭")
            expect(canvas).to_be_visible()
        step = counter.inner_text()
        click("关闭")
        expect(at("dialog")).to_have_count(0)
        expect(at(".step-counter strong")).to_have_text(step)
        click("3D 空间预演")
        expect(canvas).to_have_attribute("data-surface", "wire" if wire else "webgl")
        p.wait_for_timeout(460)
        p.keyboard.press("Escape")
        expect(at("dialog")).to_have_count(0)
        assert not errors, errors
        print(tag, "resume", step, "reopen and Escape OK", flush=True)
    finally:
        p.screenshot(path=OUT / (tag + "-space.png"))
        b.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        run(pw.webkit)
        run(pw.chromium)
        run(pw.chromium, 320, True, False)
        run(pw.webkit, 1280, False, False)
