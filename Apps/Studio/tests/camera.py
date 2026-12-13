"""Headless camera path. Feed a photo to Chromium's test device, never the hardware camera."""

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ffmpeg = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
if not ffmpeg:
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    source = Path(temp) / "wall.y4m"
    subprocess.run(
        [
            ffmpeg,
            "-v",
            "error",
            "-i",
            str(ROOT / "assets/quartz.jpg"),
            "-vf",
            "scale=648:1152,format=yuv420p,fps=25",
            "-frames:v",
            "1",
            "-f",
            "yuv4mpegpipe",
            str(source),
        ],
        check=True,
    )
    browser = pw.chromium.launch(
        channel=os.environ.get("CHROME_CHANNEL", "chrome"),
        args=[
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--use-file-for-fake-video-capture=" + str(source),
        ],
    )
    page = browser.new_page(viewport={"width": 1360, "height": 840})
    page.set_default_timeout(20000)
    page.on("pageerror", lambda e: print(str(e)[:180]))
    page.goto(os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri()))
    page.wait_for_selector(".move")
    page.locator(".wall-picker").click()
    click = lambda title: page.get_by_role("button", name=title, exact=True).click()
    click("拍摄岩墙")
    click("拍照")
    expect(page.locator(".camera-preview img")).to_be_visible()
    click("重拍")
    click("拍照")
    click("使用照片")
    expect(page.locator(".loading")).to_have_count(0)
    expect(page.locator(".metadata")).to_contain_text("AI 建议")
    expect(page.locator(".wall-picker")).to_contain_text("我的岩墙")
    expect(page.locator(".move")).not_to_have_count(0)
    print(
        "PASS: camera test device, shutter, retake, import, local AI",
        page.locator(".metadata").inner_text().replace("\n", " "),
    )
    browser.close()
