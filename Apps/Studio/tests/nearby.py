"""Correct the paused wall in place along with scroll, interruption and undo checks."""

import os
import math
from playwright.sync_api import expect, sync_playwright
from navigation import URL, OBSERVE, OUT, ROOT
from wall_intent import READ


def on_screen(el):
    return el.evaluate("""e=>{
       const r=e.getBoundingClientRect()
       return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&
       e.contains(document.elementFromPoint(r.left+r.width/2, r.top+r.height/2))
    }""")


def exercise(browser, width, height):
    engine = browser.browser_type.name
    page = browser.new_page(
        viewport=dict(width=width, height=height),
        is_mobile=width <= 840,
        has_touch=True,
        reduced_motion="reduce" if width == 320 else "no-preference",
    )
    page.set_default_timeout(8500)
    # Opening the bundled file in a fresh process can take longer than an
    # element action. Time navigation separately in launch.py.
    page.set_default_navigation_timeout(25000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:150]))
    page.add_init_script(OBSERVE)
    at = page.locator
    btn = lambda n: page.get_by_role("button", name=n, exact=True)
    shot = lambda s: page.screenshot(path=OUT / f"{engine}-{width}-{s}.png")

    def mainline():
        expect(at(".stored")).to_be_visible()
        wall = page.evaluate(READ)
        return wall, next(l for l in wall["lines"] if l["id"] == wall["current"])

    def hold_start(x, y):
        page.mouse.move(x, y)
        page.mouse.down()
        expect(at(".press-meter[data-ready=yes]")).to_be_visible(timeout=1350)

    try:
        page.goto(URL, wait_until="commit")
        with page.expect_file_chooser() as pick:
            btn("相册").tap()
        pick.value.set_files(ROOT / "assets" / "quartz.jpg")
        expect(at(".stage.finding")).to_be_visible(timeout=20000)
        btn("下一步").tap()
        btn("下一步").tap()
        page.wait_for_timeout(750)
        step = at(".step-counter strong").inner_text()
        wall, line = mainline()
        pts = at(".stage > canvas").bounding_box()
        l, t, w, h = page.evaluate("window.photo")

        def available(x, y):
            if x < 10 or x > width - 10 or y < 14 or y > height - 10:
                return False
            return page.evaluate(
                '([x,y])=>document.elementFromPoint(x,y)?.matches(".stage > canvas")', [x, y]
            )

        choices = []
        free = []
        for grip in wall["holds"]:
            if grip["source"] == "volume" or grip["id"] in line["ids"]:
                continue
            x = pts["x"] + l + w * grip["x"] / wall["width"]
            y = pts["y"] + t + h * grip["y"] / wall["height"]
            if available(x, y):
                choices.append((grip["radius"], grip["id"], x, y))
        for i in range(1, 12):
            for j in range(1, 12):
                u, v = i / 12, j / 12
                x, y = pts["x"] + l + w * u, pts["y"] + t + h * v
                d = min(
                    math.hypot(u * wall["width"] - p["x"], v * wall["height"] - p["y"])
                    - 1.35 * p["radius"]
                    for p in wall["holds"]
                )
                if d * w / wall["width"] > 15 and available(x, y):
                    free.append((d, x, y))
        assert choices and free, (len(choices), len(free))
        _, key, x, y = max(choices)
        _, bx, by = max(free)
        hold_start(bx, by)
        page.mouse.move(6, pts["y"] + pts["height"] + 40)
        page.mouse.up()
        page.wait_for_timeout(300)
        assert mainline()[1] == line
        hold_start(x, y)
        shot("join")
        page.mouse.up()
        expect(at(".toast")).to_contain_text("已补", timeout=1300)
        _, added = mainline()
        assert added["id"] == line["id"] and set(added["ids"]) == set(line["ids"]) | {key}
        expect(at("main.play")).to_be_visible()
        at(".toast button").tap()
        page.wait_for_timeout(460)
        after = mainline()[1]
        diff = {
            k: (str(line.get(k))[:60], str(after.get(k))[:60])
            for k in set(line) | set(after)
            if line.get(k) != after.get(k)
        }
        assert not diff and at(".step-counter strong").inner_text() == step, (
            diff,
            step,
            at(".step-counter strong").inner_text(),
        )
        hold_start(bx, by)
        page.mouse.up()
        expect(at(".toast")).to_contain_text("已补")
        at(".toast button").tap()
        page.wait_for_timeout(660)
        again = mainline()[1]
        assert all(again.get(k) == v for k, v in line.items())
        expect(at(".counts")).to_contain_text("0 次尝试")
        record = btn("记一次尝试")
        assert on_screen(record)
        record.tap()
        expect(btn("这次完攀")).to_be_visible()
        for n in ["这次完攀", "再记一次", "撤销"]:
            assert on_screen(at(".session").get_by_role("button", name=n, exact=True)), n
        shot("record")
        at(".session").get_by_role("button", name="撤销", exact=True).tap()
        expect(at(".counts")).to_contain_text("0 次尝试")
        record.tap()
        btn("这次完攀").tap()
        expect(at(".counts")).to_contain_text("1 次尝试")
        expect(at(".counts")).to_contain_text("已完攀")
        page.wait_for_timeout(280)
        shot("sent")
        assert on_screen(record)
        # Check the visible text boxes as well as the hit targets. A flex
        # item can have a correct centre while its label crosses a sibling.
        conflicts = page.evaluate("""()=>{
          const nodes=[...document.querySelectorAll('.tabs button,.session button')].filter(el=>el.offsetWidth)
          const row=nodes.map(el=>{
            const r=el.getBoundingClientRect(),text=document.createRange()
            text.selectNodeContents(el)
            const rect=text.getBoundingClientRect()
            return {name:el.innerText,left:Math.min(r.left,rect.left),right:Math.max(r.right,rect.right),y:r.top+r.height/2}
          })
          return row.flatMap((a,i)=>row.slice(i+1).filter(b=>Math.abs(a.y-b.y)<18&&Math.min(a.right,b.right)>1+Math.max(a.left,b.left)).map(b=>[a.name,b.name]))
        }""")
        assert not conflicts, conflicts
        saved = mainline()[1]
        assert len(saved["attempts"]) == 2 and saved["attempts"][0].get("retracted")
        assert saved["attempts"][1]["outcome"] == "sent"
        assert not errors, errors
        print(
            engine, width, "drag away, reuse existing, new hold, undo twice, log, retract, confirm send"
        )
    except Exception:
        shot("near-error")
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
                for w, h in [(390, 844), (320, 568), (375, 667), (1280, 800)]:
                    exercise(b, w, h)
            finally:
                b.close()
