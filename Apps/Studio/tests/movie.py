"""Exercise the real renderer and the browser's local encoder."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
out = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch" / "previews"))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    for engine in os.environ.get("BROWSERS", "chromium webkit").split():
        b = getattr(pw, engine).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine == "chromium" else {})
        )
        page = b.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:190]))
        page.on("console", lambda msg: print("console", msg.text[:90]) if msg.type == "error" else None)
        page.set_default_timeout(20000)
        page.goto(os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri()))
        page.wait_for_selector(".move")
        page.wait_for_timeout(300)
        print(engine, page.locator(".metadata").inner_text().replace("\n", " / "), flush=True)
        page.screenshot(path=out / (engine + "-desktop.png"))
        button = lambda title: page.get_by_role("button", name=title, exact=True)
        button("更多操作").click()
        button("导出预演").click()
        with page.expect_download() as pending:
            button("保存图片").click()
        pending.value.save_as(out / (engine + "-poster.png"))
        page.get_by_label("镜头跟随动作").check()
        if button("生成视频").count():
            button("生成视频").click()
            page.wait_for_timeout(500)
            button("取消生成").click()
            expect(button("生成视频")).to_be_visible()
            button("生成视频").click()
            try:
                page.locator("video").wait_for(state="visible", timeout=50000)
                page.wait_for_function(
                    "()=>{const el=document.querySelector('video');return el.videoWidth>0 || el.error}"
                )
                print(
                    page.locator("video").evaluate(
                        "(el)=>[el.videoWidth,el.videoHeight,el.duration,el.error?.message]"
                    ),
                    flush=True,
                )
                with page.expect_download() as pending:
                    page.locator("dialog .primary").click()
                ext = Path(pending.value.suggested_filename).suffix
                target = out / (engine + "-movie" + ext)
                pending.value.save_as(target)
                assert target.stat().st_size > 80000 and not errors
                print("saved", target.name, target.stat().st_size, flush=True)
            except Exception:
                print(page.locator("dialog").inner_text()[-290:], errors)
                raise
        else:
            print("No video encoder, image-only mode", flush=True)
        b.close()
