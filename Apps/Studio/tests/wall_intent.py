"""Finger intent must survive a worker hand-off, but not pan, cancellation or dismissal."""

import math
import os

from playwright.sync_api import expect, sync_playwright

from experience import streamed
from navigation import OBSERVE, OUT
from point_play import PHOTO

READ = """async () => {
 const db=await new Promise((ok,bad)=>{const r=indexedDB.open('linewise-studio');r.onsuccess=()=>ok(r.result);r.onerror=bad})
 const rows=await new Promise((ok,bad)=>{const r=db.transaction('walls').objectStore('walls').getAll();r.onsuccess=()=>ok(r.result);r.onerror=bad})
 db.close()
 const {image,...wall}=rows[0]
 return wall
}"""


def stage_points(page, wall):
    photo = page.evaluate("window.photo")
    l, t, w, h = photo
    root = page.locator(".stage > canvas").bounding_box()

    def visible(x, y):
        return page.evaluate(
            '([x,y])=>document.elementFromPoint(x,y)?.matches(".stage > canvas")', [x, y]
        )

    groups = []
    for line in wall["lines"]:
        group = []
        if len(line["ids"]) < 4:
            continue
        for grip in wall["holds"]:
            key = grip["id"]
            if key not in line["ids"] or sum(key in r["ids"] for r in wall["lines"]) != 1:
                continue
            u, v = grip["x"] / wall["width"], grip["y"] / wall["height"]
            x, y = root["x"] + l + w * u, root["y"] + t + h * v
            if visible(x, y):
                group.append((grip["radius"], x, y, u, v, line["title"], line["id"]))
        if group:
            groups.append(max(group))
    groups.sort(reverse=True, key=lambda g: g[-1] == wall["current"])
    assert len(groups) > 1 and groups[0][-1] == wall["current"]
    empty = []
    for i in range(2, 19, 2):
        for j in range(2, 19, 2):
            u, v = i / 20, j / 20
            x, y = root["x"] + l + w * u, root["y"] + t + h * v
            d = min(
                math.hypot(u * wall["width"] - p["x"], v * wall["height"] - p["y"]) - p["radius"] * 1.6
                for p in wall["holds"]
            )
            if d * w / wall["width"] > 16 and visible(x, y):
                empty.append((d, x, y))
    assert empty
    return groups[0], max(groups[1:]), max(empty)[1:]


def check(browser, late=None):
    name = browser.browser_type.name
    with streamed() as (url, release, premature):
        page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        page.set_default_timeout(14000)
        page.add_init_script(OBSERVE)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:180]))
        at = page.locator

        def button(n):
            return page.get_by_role("button", name=n, exact=True)

        def idle(title):
            page.wait_for_timeout(380)
            expect(at("h1")).to_have_text(title, timeout=800)
            expect(at(".stage.finding")).to_be_visible(timeout=700)
            expect(button("播放")).to_be_visible(timeout=700)
            assert not at(".grip-card").count()
            assert not float(at('input[aria-label="预演进度"]').input_value())

        try:
            page.goto(url, wait_until="commit")
            with page.expect_file_chooser() as photo:
                button("相册").tap()
            photo.value.set_files(PHOTO)
            img = at('.read-photo img[src^="data:"]')
            expect(img).to_be_visible()
            img.evaluate("el=>el.decode()")
            if late:
                _, _, _, u, v, title, key = late
                x, y = img.evaluate(
                    """(img,[u,v])=>{
                   const r=img.getBoundingClientRect(),w=img.naturalWidth,h=img.naturalHeight
                   const k=Math.min(r.width/w,r.height/h)
                   return [r.left+r.width/2+(u-.5)*w*k,r.top+r.height/2+(v-.5)*h*k]}""",
                    [u, v],
                )
                page.mouse.move(x, y)
                page.mouse.down()
                expect(at(".scan-anchor")).to_be_visible(timeout=1500)
            else:
                r = img.bounding_box()
                x, y = r["x"] + r["width"] / 2, r["y"] + r["height"] / 2
                page.mouse.move(x, y)
                page.mouse.down()
                page.mouse.move(x, r["y"] + r["height"] + 10)
                page.mouse.up()
                expect(at(".scan-anchor")).to_have_count(0)
            assert not premature.is_set()
            release.set()
            expect(at(".stage.finding")).to_be_visible(timeout=23000)
            expect(at(".stored")).to_be_visible()
            if late:
                page.mouse.up()
                expect(at("h1")).to_have_text(title, timeout=2200)
                expect(button("暂停")).to_be_visible(timeout=2000)
                button("暂停").tap()
                print(name, "press crosses scan transition to", title)
                return
            page.wait_for_timeout(900)
            wall = page.evaluate(READ)
            a, b, blank = stage_points(page, wall)
            x, y = b[1:3]
            title = a[-2]
            frame = page.evaluate("window.photo")
            page.touchscreen.tap(*blank)
            idle(title)
            page.touchscreen.tap(x, y)
            page.touchscreen.tap(x, y)
            idle(title)
            after = page.evaluate("window.photo")
            assert after[2] > frame[2] * 1.8
            center = at(".stage > canvas").bounding_box()
            for _ in range(2):
                page.touchscreen.tap(center["width"] / 2, center["y"] + center["height"] / 2)
            idle(title)
            restored = page.evaluate("window.photo")
            assert max(abs(i - j) for i, j in zip(frame, restored)) < 1.1, (frame, restored)
            page.mouse.move(*a[1:3])
            page.mouse.down()
            page.wait_for_timeout(380)
            page.mouse.move(x, y, steps=7)
            expect(at(".point-response")).to_contain_text(b[-2], timeout=600)
            expect(at(".point-response")).to_contain_text("松开", timeout=600)
            expect(at(".point-response .grip-photo")).to_be_visible(timeout=700)
            assert at(".point-response span").evaluate(
                "(s)=>s.scrollWidth<=s.clientWidth && s.getBoundingClientRect().left>=0 && s.getBoundingClientRect().right<=innerWidth"
            )
            page.screenshot(path=OUT / f"{name}-sweep.png")
            page.mouse.move(*blank)
            page.mouse.up()
            idle(title)
            assert max(abs(i - j) for i, j in zip(frame, page.evaluate("window.photo"))) < 1.1
            page.mouse.move(*a[1:3])
            page.mouse.down()
            page.wait_for_timeout(380)
            page.mouse.move(x, y, steps=4)
            page.mouse.up()
            expect(at("h1")).to_have_text(b[-2], timeout=1800)
            expect(button("暂停")).to_be_visible(timeout=1800)
            page.wait_for_timeout(530)
            button("暂停").tap()
            playhead = at('input[aria-label="预演进度"]')
            pos = playhead.input_value()
            page.wait_for_timeout(220)
            assert pos == playhead.input_value() and float(pos) > 0
            expect(at(".counts")).to_contain_text("0 次尝试")
            page.reload()
            expect(at("h1")).to_have_text(b[-2])
            expect(at(".stage.finding")).to_have_count(0)
            expect(button("播放")).to_be_visible()
            print(name, "miss → double tap ×2 → sweep cancel → sweep play → pause → reload OK")
            return b
        finally:
            release.set()
            page.context.close()
            assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            browser = engine.launch(
                **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine == pw.chromium else {})
            )
            try:
                target = check(browser)
                check(browser, target)
            finally:
                browser.close()
