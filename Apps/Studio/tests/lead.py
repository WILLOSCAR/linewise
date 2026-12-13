"""Choose a real second lead, persist, compare against the original, restore."""

import json
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.getenv("PREVIEW_DIR", ROOT.parents[1] / ".scratch/previews"))
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
OUT.mkdir(exist_ok=True, parents=True)


def run(engine, width):
    mobile = width < 840
    browser = engine.launch(
        **({"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    page = browser.new_page(
        viewport={"width": width, "height": 844 if width >= 380 else 667},
        is_mobile=mobile,
        has_touch=mobile,
    )
    page.set_default_timeout(16000)
    at = page.locator
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:130]))

    def tap(label):
        b = page.get_by_role("button", name=label, exact=True)
        if mobile:
            b.tap()
        else:
            b.click()

    def backup():
        tap("更多操作")
        with page.expect_download() as save:
            tap("导出照片与记录")
        w = json.loads(save.value.path().read_text())["wall"]
        save.value.delete()
        return w, next(l for l in w["lines"] if l["id"] == w["current"])

    def hand(plan):
        return next(m["limb"] for m in plan["moves"] if m["limb"] < 2)

    def snap(name):
        page.wait_for_timeout(430)
        page.screenshot(path=OUT / f"lead-{engine.name}-{width}-{name}.png")

    try:
        page.goto(URL)
        with page.expect_file_chooser() as event:
            tap("相册")
        event.value.set_files(ROOT / "assets/slate.jpg")
        expect(at('[title="已保存到本机"]')).to_be_visible(timeout=30000)
        _, a = backup()
        other = 1 - hand(a["plan"])
        tap("对比 Beta")
        expect(at(".step-counter strong")).not_to_have_text("00")
        dock = at(".compare-switch").bounding_box()
        box = at(".stage canvas").bounding_box()
        assert dock["x"] + dock["width"] < box["x"] + box["width"] * 0.26
        choices = page.get_by_label("选择对比方案", exact=True)
        print(
            engine.name,
            width,
            at(".duo").inner_text().replace("\n", "/"),
            at(".duo option").all_text_contents(),
            flush=True,
        )
        choices.select_option(value=f"lead-{other}")
        tap("下一处差异")
        snap("compare")
        tap("另存 B")
        expect(at(".lead-title")).to_be_visible()
        snap("saved")
        expect(at('[title="已保存到本机"]')).to_be_visible()
        page.reload()
        expect(at(".lead-title")).to_be_visible()
        w, b = backup()
        original = next(l for l in w["lines"] if l["id"] == a["id"])
        assert original["plan"] == a["plan"] and original["ids"] == b["ids"]
        assert b["plan"]["lead"] == hand(b["plan"]) == other
        contacts = b["plan"]["initial"][:]
        for move in b["plan"]["moves"]:
            contacts[move["limb"]] = move["to"]
        assert contacts[:2] == [a["top"], a["top"]]
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        tap("对比 Beta")
        expect(at(".duo")).to_contain_text("打开备选")
        tap("打开备选")
        expect(at("h1")).to_have_text(a["title"])
        assert not errors, errors
        print("PASS distinct lead, endpoints, stable A, independent saved B, reopen")
    except Exception:
        snap("failure")
        raise
    finally:
        browser.close()


with sync_playwright() as pw:
    run(pw.chromium, 390)
    run(pw.webkit, 320)
    run(pw.webkit, 1240)
