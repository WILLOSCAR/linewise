"""Measure what the built app actually emits using ordinary UI and file downloads."""

import argparse
import json
import os
import time
from pathlib import Path
from statistics import median

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("images", type=Path)
parser.add_argument("out", type=Path)
parser.add_argument("--browser", default="chromium", choices=["chromium", "webkit"])
dataset = parser.add_mutually_exclusive_group()
dataset.add_argument(
    "--training", action="store_true", help="Sláma training photographs for diagnostics only"
)
dataset.add_argument("--climbinst", action="store_true")
dataset.add_argument(
    "--rf-validation", action="store_true", help="121 files with .rf. in ClimbInst validation/"
)
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)
if args.climbinst or args.rf_validation:
    paths = sorted(
        p for p in (args.images / "images").iterdir() if p.suffix.lower() in {".png", ".jpg", ".jpeg"}
    )
    if args.rf_validation:
        paths = [p for p in paths if ".rf." in p.name]
    assert len(paths) == (121 if args.rf_validation else 50)
else:
    dev = ["bh-0074", "bh-0689", "bh-phone-126", "sm-082"]
    paths = [args.images / (name + ".jpg") for name in dev]
    if args.training:
        manifest = json.loads((ROOT / "vision/kaggle-v4.json").read_text())
        paths = sorted(
            args.images / key.replace("/", "-")
            for key in manifest
            if key.endswith(".jpg")
            and key != "sm/650.jpg"
            and Path(key.replace("/", "-")).stem not in dev
        )
        assert len(paths) == 14
        print("Diagnostic training photographs. Keep separate from held-out evaluation.")
with sync_playwright() as p:
    engine = getattr(p, args.browser)
    browser = engine.launch(
        **({"channel": os.environ.get("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {})
    )
    ctx = browser.new_context(viewport={"width": 1280, "height": 790})
    page = ctx.new_page()
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:150]))
    page.on(
        "request",
        lambda r: errors.append("outbound request") if r.url.startswith(("http:", "https:")) else None,
    )
    page.goto(os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri()))
    page.wait_for_selector(".move")
    timings = []
    count = 0
    seen = set()
    for i, path in enumerate(paths):
        with page.expect_file_chooser() as chooser:
            page.get_by_role("button", name="相册", exact=True).click()
        start = time.monotonic()
        chooser.value.set_files(path.resolve())
        expect(page.locator(".loading")).to_have_count(0, timeout=30000)
        expect(page.locator(".wall-picker")).to_contain_text("我的岩墙")
        timings.append(time.monotonic() - start)
        page.get_by_role("button", name="更多操作", exact=True).click()
        with page.expect_download() as pending:
            page.get_by_role("button", name="导出照片与记录", exact=True).click()
        item = pending.value
        wall = json.loads(item.path().read_text())["wall"]
        item.delete()
        assert wall["model"] not in ["manual", "unavailable"] and not errors, errors
        assert wall["id"] not in seen and wall.get("sample") is None, path.name
        seen.add(wall["id"])
        result = {
            k: wall[k]
            for k in ["width", "height", "resolution", "model", "holds", "lines", "profile", "current"]
        }
        result["reflection"] = wall.get("reflection")
        (args.out / (path.stem + ".json")).write_text(json.dumps(result, ensure_ascii=False))
        count += bool(wall["lines"][0].get("plan"))
        print(
            i + 1,
            path.name,
            wall["resolution"],
            len(wall["holds"]),
            len(wall["lines"]),
            round(timings[-1], 2),
            flush=True,
        )
    print(
        "Read",
        len(paths),
        "with plans",
        count,
        "median seconds",
        round(median(timings), 3),
        "max",
        round(max(timings), 3),
    )
    browser.close()
