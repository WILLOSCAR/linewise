"""One ideal tap at each missed Sláma hold. This is assisted, never automatic recall.

Requires local development photographs, OpenCV and Playwright. No wall, mask,
route or click is injected into the application. The browser imports the
original JPEG and exports the same file a user would receive.
"""

from collections import Counter
from pathlib import Path
import argparse
import json
import os
from statistics import median
import time
import cv2
import numpy as np
from playwright.sync_api import sync_playwright, expect
from dataset import records

ROOT = Path(__file__).resolve().parents[1]
URL = os.environ.get("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())


def taps(w, image, labels):
    # Same 1280 grid and descending one-to-one IoU matching as evaluate.py.
    h, width = image.shape[:2]
    a, b = [max(1, round(n * 1280 / max(h, width) / 32)) * 32 for n in [width, h]]

    def raster(points):
        mask = np.zeros((b, a), np.uint8)
        cv2.fillPoly(mask, [np.rint(points).astype(np.int32)], 1)
        return mask

    truth = [raster(poly * [a / width, b / h]) for poly, kind, _ in labels if kind == "hold"]

    def mask(hold):
        if not hold["poly"]:
            return np.zeros((b, a), np.uint8)
        return raster([(pt["x"] * a / w["width"], pt["y"] * b / w["height"]) for pt in hold["poly"]])

    def iou(x, y):
        return np.count_nonzero(x & y) / max(np.count_nonzero(x | y), 1)

    boxes = [cv2.boundingRect(p) for p in truth]
    pairs = []
    for i, hold in enumerate(w["holds"]):
        if hold["source"] != "model":
            continue
        p = mask(hold)
        x, y, xw, yh = cv2.boundingRect(p)
        for j, (u, v, uw, vh) in enumerate(boxes):
            if x >= u + uw or x + xw <= u or y >= v + vh or y + yh <= v:
                continue
            score = iou(p, truth[j])
            if score >= 0.5:
                pairs.append((score, i, j))
    used = set()
    found = set()
    for _, i, j in sorted(pairs, reverse=True):
        if i not in used and j not in found:
            used.add(i)
            found.add(j)
    print("matched / labelled", len(found), len(truth), flush=True)
    for j, t in enumerate(truth):
        if j in found:
            continue
        interior = cv2.distanceTransform(t, cv2.DIST_L2, 5)
        y, x = np.unravel_index(interior.argmax(), t.shape)
        yield j, float(x / a), float(y / b), lambda hold, t=t: iou(t, mask(hold))


def run(page, root, name, image, labels, hold):
    at = page.locator

    def click(key):
        page.get_by_role("button", name=key, exact=True).click()

    def backup():
        click("更多操作")
        with page.expect_download() as pending:
            click("导出照片与记录")
        download = pending.value
        wall = json.loads(download.path().read_text())["wall"]
        download.delete()
        return wall

    with page.expect_file_chooser() as ch:
        click("相册")
    ch.value.set_files(root / (name + ".jpg"))
    expect(at(".loading")).to_have_count(0, timeout=30000)
    expect(at('[title="已保存到本机"]')).to_be_visible()
    w = backup()
    assert w["resolution"] == 1280 and w.get("sample") is None
    click("更多操作")
    click("手动选一条线")
    expect(at(".hold-grid button")).to_have_count(0)
    canvas = at(".stage canvas")
    rect = canvas.bounding_box()
    s = min(rect["width"] / w["width"], rect["height"] / w["height"])
    results = []
    for j, x, y, overlap in taps(w, image, labels):
        px = rect["x"] + rect["width"] * 0.5 + (x - 0.5) * w["width"] * s
        py = rect["y"] + rect["height"] * 0.5 + (y - 0.5) * w["height"] * s
        row = {"name": name, "index": j, "x": x, "y": y}
        results.append(row)
        if not canvas.evaluate("(el,[x,y])=>document.elementFromPoint(x,y)===el", [px, py]):
            row["source"] = "covered"
            continue
        t = time.monotonic()
        page.mouse.click(px, py, delay=510 if hold else 0)
        expect(at(".hold-panel")).to_be_visible()
        expect(at(".hold-panel small")).not_to_contain_text("正在描边", timeout=10000)
        elapsed = time.monotonic() - t
        after = backup()
        line = next(l for l in after["lines"] if l["id"] == after["current"])
        assert len(line["ids"]) == 1
        item = next(h for h in after["holds"] if h["id"] == line["ids"][0])
        row.update(source=item["source"], iou=overlap(item), seconds=elapsed, points=len(item["poly"]))
        click("撤销")
        expect(at(".hold-grid button")).to_have_count(0)
        if len(results) % 20 == 0:
            print(name, len(results), "inspected", flush=True)
    return results


def report(rows):
    if not rows:
        return
    regions = [r for r in rows if r["source"] == "region"]
    trials = [r for r in rows if r["source"] in ("user", "region")]
    print(
        len(rows),
        "misses",
        dict(Counter(r["source"] for r in rows)),
        len(trials),
        "local inference requests",
        sum(r["iou"] >= 0.5 for r in regions),
        "recovered IoU >= .5",
        "median seconds",
        round(median(r["seconds"] for r in trials), 3) if trials else "-",
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--hold", action="store_true", help="Long press to ignore existing hit areas")
    args = parser.parse_args()
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=os.environ.get("CHROME_CHANNEL", "chrome"))
        page = browser.new_page(viewport={"width": 1840, "height": 1220})
        page.set_default_timeout(24000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:130]))
        page.goto(URL)
        page.wait_for_selector(".move")
        for name, image, labels in records(args.data, False):
            print(name, flush=True)
            rows = run(page, args.data, name, image, labels, args.hold)
            report(rows)
            results += rows
            args.out.write_text(json.dumps(results))
            assert not errors, errors
        report(results)
        browser.close()
