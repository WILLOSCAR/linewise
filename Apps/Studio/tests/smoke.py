"""Run against the actual single-file artifact, without a model server or fixtures of output."""

import json
import os
import tempfile
import time
from pathlib import Path

from button_names import SPEED
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run(engine, mobile, url):
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    context = browser.new_context(
        viewport=({"width": 390, "height": 844} if mobile else {"width": 1360, "height": 800}),
        has_touch=mobile,
        is_mobile=mobile,
        device_scale_factor=2 if mobile else 1,
    )
    page = context.new_page()
    page.set_default_timeout(15000)
    errors, external = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text[:200]) if msg.type == "error" else None)
    page.on(
        "request",
        lambda req: external.append(req.url[:60])
        if req.url.startswith(("http:", "https:")) and not req.url.startswith(url)
        else None,
    )
    at = page.locator

    def click(label):
        control = page.get_by_role("button", name=label, exact=True)
        if mobile:
            control.tap()
        else:
            control.click()

    def finish_loading():
        expect(at(".loading")).to_have_count(0)
        expect(at("canvas")).to_be_visible()

    try:
        t = time.monotonic()
        page.goto(url)
        finish_loading()
        expect(at(".move")).not_to_have_count(0)
        print(
            engine.name,
            "phone" if mobile else "laptop",
            url[:5],
            "load %.2fs" % (time.monotonic() - t),
            at(".metadata").inner_text().replace("\n", " "),
            flush=True,
        )
        assert at(".move").count() > 5
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        click("上一步")
        start = at(".step-counter").inner_text()
        click("下一步")
        assert start != at(".step-counter").inner_text()
        click(SPEED)
        click("2×")
        click("播放")
        page.wait_for_timeout(460)
        click("暂停")
        click("循环当前动作")
        page.wait_for_timeout(1030)
        click("结束单步循环")
        click("暂停")
        click("全屏预演")
        expect(at("aside")).to_be_hidden()
        click("退出全屏")
        click("图层")
        click("镜头跟随")
        click("岩点编号")
        expect(page.get_by_role("button", name="岩点编号")).to_have_attribute("aria-pressed", "true")
        click("上一姿势")
        click("只看这条线")
        click("图层")
        click("查看原图")
        click("恢复标记")
        first = at("h1").inner_text()
        at(".palette button").nth(1).click()
        assert first != at("h1").inner_text()
        at(".palette button").first.click()
        click("编辑岩点")
        count = at(".hold-grid button").count()
        at(".hold-grid button").nth(3).click()
        click("从线路移除")
        assert at(".hold-grid button").count() == count - 1
        click("撤销")
        assert at(".hold-grid button").count() == count
        click("重做")
        assert at(".hold-grid button").count() == count - 1
        click("撤销")
        click("完成编辑")
        click("保存岩墙")
        expect(at('[title="已保存到本机"]')).to_be_visible()
        click("大跨")
        click("稳步")
        click("下一步")
        if mobile:
            click("调动作")
        else:
            at(".move.selected button").filter(has_text="调动作").click()
        click("左手")
        click("插入一步")
        click("删去这步")
        click("完成")
        if mobile:
            click("钉住这一步")
        else:
            at(".move.selected button").filter(has_text="钉住").click()
        click("记一次尝试")
        click("这次完攀")
        click("记一次尝试")
        click("撤销")
        click("我的 Beta")
        note = "左脚换点，先转髋再出手"
        at("textarea").fill(note)
        click("保存 Beta")
        expect(at(".attempt")).to_have_count(1)
        expect(at(".outcomes .on")).to_have_text("已完攀")
        expect(at('[title="已保存到本机"]')).to_be_visible()
        page.reload()
        finish_loading()
        click("线路库")
        expect(at(".tile")).to_have_count(1)
        expect(at(".tile p")).to_have_text(note)
        at(".tile").first.click()
        click("我的 Beta")
        expect(at("textarea")).to_have_value(note)
        expect(at(".attempt")).to_have_count(1)
        click("记一次")
        expect(at(".attempt")).to_have_count(2)
        expect(at(".outcomes .on").first).to_have_text("待确认")
        at(".attempt").first.get_by_text("未完成").click()
        expect(at('[title="已保存到本机"]')).to_be_visible()
        click("线路库")
        with tempfile.TemporaryDirectory() as d:
            with page.expect_download() as pending:
                click("导出")
            path = Path(d, "records.json")
            pending.value.save_as(path)
            payload = json.loads(path.read_text())
            assert payload["schema"] == "linewise.studio.1"
            w = payload["wall"]
            line = next(l for l in w["lines"] if l["id"] == w["current"])
            assert (
                line["beta"] == note
                and len(line["plan"]["moves"]) > 0
                and w["image"].startswith("data:image/jpeg")
            )
            assert set(a["outcome"] for a in line["attempts"] if not a.get("retracted")) == {
                "sent",
                "not_sent",
            }
        click("删除岩墙")
        click("确认删除")
        expect(at(".tile")).to_have_count(0)
        at('input[aria-label="从备份文件恢复"]').set_input_files(
            {
                "name": "restore.json",
                "mimeType": "application/json",
                "buffer": json.dumps(payload).encode(),
            }
        )
        expect(at('[title="已保存到本机"]')).to_be_visible()
        click("我的 Beta")
        expect(at("textarea")).to_have_value(note)
        expect(at(".attempt")).to_have_count(2)
        click("线路库")
        expect(at(".tile")).to_have_count(1)
        click("删除岩墙")
        click("确认删除")
        expect(at(".tile")).to_have_count(0)
        click("添加岩墙")
        at('input[aria-label="导入照片"]').set_input_files(ROOT / "assets/quartz.jpg")
        finish_loading()
        expect(at(".wall-picker")).to_contain_text("我的岩墙")
        expect(at(".metadata")).to_contain_text("AI 建议")
        assert at(".move").count() >= 3
        click("框选精读")
        canvas = at("canvas").bounding_box()
        page.mouse.move(canvas["x"] + canvas["width"] * 0.34, canvas["y"] + canvas["height"] * 0.25)
        page.mouse.down()
        page.mouse.move(
            canvas["x"] + canvas["width"] * 0.69, canvas["y"] + canvas["height"] * 0.85, steps=10
        )
        page.mouse.up()
        click("精读选区")
        finish_loading()
        click("框选精读")
        click("透视校正")
        click("提亮")
        canvas = at("canvas").bounding_box()
        for x, y in [(0.42, 0.28), (0.56, 0.25), (0.57, 0.76), (0.43, 0.8)]:
            at("canvas").click(position={"x": canvas["width"] * x, "y": canvas["height"] * y})
        click("校正并精读")
        finish_loading()
        expect(at(".wall-picker")).to_contain_text("我的岩墙")
        # A white photo has no route. Manual authoring must still work.
        blank = page.evaluate("""()=>{const c=document.createElement('canvas'); c.width=600;c.height=800;
          const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,600,800); return c.toDataURL().split(',')[1]}""")
        import base64

        at(".wall-picker").click()
        at('input[aria-label="导入照片"]').set_input_files(
            {"name": "blank.png", "mimeType": "image/png", "buffer": base64.b64decode(blank)}
        )
        finish_loading()
        expect(at(".hold-grid button")).to_have_count(0)
        for x, y in [(0.47, 0.75), (0.55, 0.55), (0.44, 0.36), (0.53, 0.19)]:
            box = at("canvas").bounding_box()
            at("canvas").click(position={"x": box["width"] * x, "y": box["height"] * y})
        expect(at(".hold-grid button")).to_have_count(4)
        click("完成编辑")
        expect(at(".move")).not_to_have_count(0)
        assert not errors, errors
        assert not external, external
        print(
            "PASS: playback, editing, independent attempts, notes, export, deletion, restore, file upload, crop, perspective, exposure, manual from blank, no outbound HTTP",
            flush=True,
        )
    except Exception:
        print("PAGE", page.locator("body").inner_text()[-440:], str(errors)[:200], flush=True)
        target = os.environ.get("LINEWISE_TEST_SCREENSHOT")
        if target:
            page.screenshot(path=target)
        raise
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        for browser_name in os.environ.get("BROWSERS", "chromium webkit").split():
            for device in os.environ.get("DEVICES", "desktop mobile").split():
                run(
                    getattr(pw, browser_name),
                    device == "mobile",
                    os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri()),
                )
