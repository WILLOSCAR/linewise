"""Time progress and redraws in the shipped player. Does not measure GPU presentation."""

import os
from math import ceil
from pathlib import Path
from statistics import median

from button_names import REWIND
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = os.getenv("STUDIO_URL", (ROOT / "dist/Linewise.html").as_uri())

# Observe the active canvas only. Draw() starts with one clearRect. Count an
# animation frame only if the wall was redrawn AND the playhead advanced.
SAMPLE = """async milliseconds => {
  const slider = document.querySelector('input[aria-label="预演进度"]')
  const context = document.querySelector('.stage canvas').getContext('2d')
  const clear = context.clearRect
  let painted = false
  context.clearRect = function (...args) {
    painted = true
    return clear.apply(this, args)
  }
  const frames = []
  try {
    const start = performance.now()
    let last = slider.valueAsNumber
    while (performance.now() - start < milliseconds && last < +slider.max) {
      const stamp = await new Promise(requestAnimationFrame)
      const value = slider.valueAsNumber
      if (painted && value !== last) frames.push([stamp, value])
      last = value
      painted = false
    }
    return frames
  } finally {
    delete context.clearRect
  }
}"""


def observe(engine):
    options = {"channel": os.getenv("CHROME_CHANNEL", "chrome")} if engine.name == "chromium" else {}
    browser = engine.launch(**options)
    try:
        page = browser.new_page(
            viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2
        )
        page.set_default_timeout(20000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)[:180]))
        page.goto(URL)

        def button(label):
            return page.get_by_role("button", name=label, exact=True)

        picker = page.locator(".wall-picker")
        for index, sample in enumerate(["暖光岩壁", "双色直壁", "浅色岩壁", "密集仰角"]):
            if index:
                picker.tap()
                page.locator(".samples button").nth(index).tap()
            expect(picker).to_contain_text(sample, timeout=20000)
            expect(page.locator(".loading")).to_have_count(0, timeout=20000)
            page.wait_for_selector(".move")
            if button(REWIND).is_enabled():
                button(REWIND).tap()
            button("图层").tap()
            if button("镜头跟随").get_attribute("aria-pressed") != "true":
                button("镜头跟随").tap()
            expect(button("镜头跟随")).to_have_attribute("aria-pressed", "true")
            button("图层").tap()
            button("播放").tap()
            frames = page.evaluate(SAMPLE, 3000)
            if button("暂停").count():
                button("暂停").tap()
            assert len(frames) > 1, (engine.name, sample, frames)
            intervals = []
            for (t, pos), (u, next_pos) in zip(frames, frames[1:]):
                assert u > t and next_pos > pos, (t, pos, u, next_pos)
                intervals.append(u - t)
            span = frames[-1][0] - frames[0][0]
            assert frames[-1][1] > 1, (sample, frames[-1])
            print(
                engine.name,
                sample,
                f"{span / 1000:.2f}s",
                f"{1000 * len(intervals) / span:.1f} redraws/s",
                f"median {median(intervals):.1f}ms",
                f"p95 {sorted(intervals)[ceil(len(intervals) * 0.95) - 1]:.1f}ms",
                f"max {max(intervals):.1f}ms",
                flush=True,
            )
            assert not errors, errors
    finally:
        browser.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        for target in (playwright.chromium, playwright.webkit):
            observe(target)
