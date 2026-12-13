"""Exercise the bundled JS channel without installing on a phone. Feed the result to the Swift specs."""

import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.webkit.launch()
    page = browser.new_page(viewport={"width": 390, "height": 730}, is_mobile=True, has_touch=True)
    page.add_init_script(
        """window.webkit={messageHandlers:{linewise:{postMessage:async data=>{window.output=data;return true}}}}"""
    )
    page.goto((Path(__file__).resolve().parents[1] / "dist/Linewise.html").as_uri())
    page.wait_for_selector(".move")
    for label in ["更多操作", "复制到训练日志", "加入训练日志"]:
        page.get_by_role("button", name=label, exact=True).tap()
    result = page.evaluate("window.output")
    record = json.loads(result)
    print("Captured", record["model"], len(record["holds"]), "holds and", len(record["poses"]), "poses")
    Path(sys.argv[1]).write_text(result)
    browser.close()
