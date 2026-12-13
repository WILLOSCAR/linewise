"""Save a real camera photo on a phone and reopen its Beta in the other desktop engine."""

from base64 import b64decode
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import sys

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from playback import ROOT, URL


def exercise(sender, receiver, path, backup):
    note = "换脚后再出手 · 第 2 步"
    errors = []

    def page_for(browser, mobile):
        page = browser.new_page(
            viewport=dict(width=390, height=844) if mobile else dict(width=1280, height=800),
            is_mobile=mobile,
            has_touch=mobile,
        )
        page.set_default_timeout(25000)
        page.on("pageerror", lambda e: errors.append(str(e)[:150]))
        page.on(
            "request",
            lambda req: errors.append("unexpected network request")
            if req.url.startswith(("https:", "http:")) and req.url != URL
            else None,
        )
        page.goto(URL, wait_until="commit")
        return page

    def action(name):
        return page.get_by_role("button", name=name, exact=True)

    def download(p):
        with page.expect_download() as exported:
            action("导出").click()
        exported.value.save_as(p)
        obj = json.loads(p.read_bytes())
        assert obj["schema"] == "linewise.studio.1"
        return obj["wall"]

    page = page_for(sender, True)
    with page.expect_file_chooser() as take:
        action("拍摄").tap()
    assert take.value.element.get_attribute("capture") == "environment"
    take.value.set_files(path)
    expect(page.locator(".wall-picker")).to_contain_text("我的岩墙", timeout=25000)
    expect(page.locator(".stored")).to_be_visible(timeout=15000)
    title = page.locator("h1").inner_text()
    for name in (
        "下一步",
        "下一步",
        "钉住这一步",
        "收藏这条线路",
        "记一次尝试",
        "这次完攀",
        "我的 Beta",
    ):
        action(name).tap()
    page.locator("textarea").fill(note)
    action("保存 Beta").tap()
    expect(page.locator(".stored")).to_be_visible()
    action("线路库").tap()
    expect(page.locator(".tile p")).to_have_text(note)
    src = download(backup)
    line = next(row for row in src["lines"] if row["id"] == src["current"])
    assert line["title"] == title and len(line["attempts"]) == 1 and line["favorite"]
    assert line["beta"] == note and line["plan"]["moves"] and line["pinned"] == 2
    jpeg = b64decode(src["image"].split(",")[1], validate=True)
    # Safari's canvas encoder can add its own colour-space/DPI tags.
    # Verify sensitive tags and orientation, not absence of the APP1 marker.
    with Image.open(path) as camera, Image.open(BytesIO(jpeg)) as photo:
        w, h = camera.size
        if camera.getexif().get(274, 1) in (5, 6, 7, 8):
            w, h = h, w
        scale = min(1, 2048 / max(w, h))
        assert photo.format == "JPEG" and photo.size == (src["width"], src["height"])
        assert abs(photo.width - w * scale) <= 0.51 and abs(photo.height - h * scale) <= 0.51
        tags = photo.getexif()
        assert tags.get(274, 1) == 1
        assert not set(tags).intersection((34853, 271, 272, 306))
        assert not set(tags.get_ifd(34665)).intersection((37500, 36867, 36868, 42033, 42037))
    page.context.close()

    # A new profile must have neither the wall nor any stored playhead.
    page = page_for(receiver, False)
    action("线路库").click()
    expect(page.locator(".tile")).to_have_count(0)
    # The first frame marked saved is also a valid time to leave the app.
    page.evaluate("""() => {
        const observer = new MutationObserver(() => {
            if (document.querySelector('.stored')) {
                window.savedAtCommit = !!localStorage.getItem('linewise.last')
                observer.disconnect()
            }
        })
        observer.observe(document.body, {childList:true,subtree:true})
    }""")
    with page.expect_file_chooser() as restore:
        action("从备份恢复").click()
    restore.value.set_files(backup)
    expect(page.locator(".stored")).to_be_visible()
    expect(page.locator("h1")).to_have_text(title)
    assert page.evaluate("window.savedAtCommit"), "restore position unavailable when Saved is displayed"
    page.reload()
    expect(page.locator("h1")).to_have_text(title, timeout=25000)
    expect(page.locator(".step-counter strong")).to_have_text("02")
    action("我的 Beta").click()
    expect(page.locator("textarea")).to_have_value(note)
    expect(page.locator(".outcomes .on")).to_have_text("已完攀")
    action("线路库").click()
    action("收藏").click()
    expect(page.locator(".tile strong")).to_have_text(title)
    dst = download(backup.with_name("returned.json"))
    assert src["id"] != dst["id"]
    for key in ("current", "lines", "holds", "image", "width", "height", "model"):
        assert src[key] == dst[key], key
    assert not errors, errors
    print(
        sender.browser_type.name,
        "→",
        receiver.browser_type.name,
        src["width"],
        src["height"],
        "no GPS or camera tags, same photo, plan, pin, favourite, note and outcome",
    )
    page.context.close()


if __name__ == "__main__":
    paths = [Path(i).resolve(strict=True) for i in sys.argv[1:]] or [ROOT / "assets/quartz.jpg"]
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        chrome = pw.chromium.launch(channel=os.environ.get("CHROME_CHANNEL", "chrome"))
        wk = pw.webkit.launch()
        try:
            for file in paths:
                for phone, desk in [(chrome, wk), (wk, chrome)]:
                    exercise(phone, desk, file, Path(tmp, "wall.json"))
        finally:
            chrome.close()
            wk.close()
