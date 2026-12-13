"""Use the actual canvas transforms and exported model to drag a limb and the pelvis."""

import json
import os
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PREVIEW_DIR", ROOT.parents[1] / ".scratch" / "previews"))
OUT.mkdir(parents=True, exist_ok=True)
URL = os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())
with sync_playwright() as pw:
    for name, width, height in [("chromium", 1440, 900), ("webkit", 390, 844), ("chromium", 360, 740)]:
        b = getattr(pw, name).launch(
            **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if name == "chromium" else {})
        )
        page = b.new_page(
            viewport={"width": width, "height": height}, is_mobile=width < 600, has_touch=width < 600
        )
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:180]))
        page.goto(URL)
        at = page.locator
        button = lambda text: page.get_by_role("button", name=text, exact=True)
        page.wait_for_selector(".move", timeout=12000)

        def extract():
            button("更多操作").click()
            with page.expect_download() as pending:
                button("导出照片与记录").click()
            result = json.loads(pending.value.path().read_text())["wall"]
            del result["image"]
            return result

        wall = extract()
        step = int(at(".step-counter strong").inner_text())
        if width >= 600:
            at(".move.selected button").filter(has_text="调动作").click()
        else:
            at('.mobile-cue button[title="调动作"]').tap()
        page.wait_for_timeout(250)
        page.screenshot(path=OUT / f"edit{width}.png")
        box = at(".stage canvas").bounding_box()
        print(name, width, step, box, flush=True)
        code = """import {frameView,projected} from './src/draw.ts';import {poseAt,solvePlan} from './src/motion.ts';
          import {selected} from './src/model.ts';const [w,width,height,i]=JSON.parse(process.argv[1]),l=w.lines[0];
          const c=solvePlan(w,l,l.plan),f=poseAt(c,i),v=frameView(w,l,width,height,false,c,undefined,width<600?'phone':'desktop'),pt=p=>projected(p,v)
          const target=selected(w,l).filter(h=>!c.frames[i].contacts.includes(h.id)).sort((a,b)=>Math.abs(a.y-f.tips[0].y)-Math.abs(b.y-f.tips[0].y))[0];
          console.log(JSON.stringify([pt(f.pelvis),pt(f.tips[0]),pt(target),target.id]))"""
        hip, hand, target, hold = json.loads(
            subprocess.check_output(
                [
                    "node",
                    "--input-type=module",
                    "-e",
                    code,
                    json.dumps([wall, box["width"], box["height"], step]),
                ],
                cwd=ROOT,
            )
        )

        def drag(a, b):
            page.mouse.move(box["x"] + a["x"], box["y"] + a["y"])
            page.mouse.down()
            page.mouse.move(box["x"] + b["x"], box["y"] + b["y"], steps=10)
            page.mouse.up()
            page.wait_for_timeout(90)

        drag(hip, {"x": hip["x"] + 14, "y": hip["y"] + 10})
        expect(button("恢复自动髋位")).to_be_visible()
        drag(hand, target)
        print("changed", at(".contacts").inner_text(), flush=True)
        at(".cue-input").fill("脚推，转髋")
        at(".cue-input").blur()
        button("完成").click()
        updated = extract()
        old = wall["lines"][0]["plan"]["moves"]
        moves = updated["lines"][0]["plan"]["moves"]
        print("target", hold, "new", moves[step - 1], flush=True)
        assert (
            moves[step - 1]["to"] == hold
            and moves[step - 1].get("aim")
            and moves[step - 1]["cue"] == "脚推，转髋"
        )
        assert moves[step:] == old[step:]
        assert not errors, errors
        b.close()
