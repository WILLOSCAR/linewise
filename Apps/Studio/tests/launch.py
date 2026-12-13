"""Measure availability of camera controls distinct from the full first inference."""

import os
from playwright.sync_api import sync_playwright
from playback import URL
from statistics import median

OBSERVE = """
window.timing={}
const changes = new MutationObserver(()=>{
 const controls=document.querySelector('header .album')
 const heading=document.querySelector('.loading h2')
 if(controls&&!controls.disabled)timing.controls??=Math.round(performance.now())
 if(heading)timing[heading.textContent]??=Math.round(performance.now())
 if(document.querySelector('.move')&&!heading) {
  timing.solved??=Math.round(performance.now())
  changes.disconnect()
 }
})
changes.observe(document,{subtree:true,childList:true,attributes:true,characterData:true})
"""


def measure(pw):
    for engine in [pw.chromium, pw.webkit]:
        browser = engine.launch(
            **(
                {"channel": os.environ.get("CHROME_CHANNEL", "chrome")}
                if engine.name == "chromium"
                else {}
            )
        )
        metrics = []
        for _ in range(int(os.getenv("REPEATS", "3"))):
            page = browser.new_page(
                viewport={"width": 390, "height": 844},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
            )
            page.add_init_script(OBSERVE)
            page.goto(URL)
            page.wait_for_selector(".move", timeout=26000)
            waits = page.evaluate(
                """()=>({...timing,loaded:Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)})"""
            )
            print(engine.name, waits, flush=True)
            assert waits["controls"] < waits["solved"]
            metrics.append(waits)
            page.close()
        print(
            engine.name,
            "first-run median ms",
            {k: median(row[k] for row in metrics) for k in ("controls", "solved")},
            flush=True,
        )
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        measure(pw)
