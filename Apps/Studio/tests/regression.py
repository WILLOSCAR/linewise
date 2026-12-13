"""Run real browser checks against one built Studio and keep per-suite diagnostics."""

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import mkdtemp
from time import monotonic
from urllib.request import urlopen

TESTS = Path(__file__).resolve().parent
ROOT = TESTS.parent
APP = ROOT / "dist" / "Linewise.html"
# read_images takes an external dataset. button_names is only a shared helper.
ALL = sorted(
    p.stem for p in TESTS.glob("*.py") if p.stem not in {"regression", "read_images", "button_names"}
)
CORE = ["open_to_play", "scan_rotation", "smoke", "phase_drag", "quick_cue"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--full", action="store_true", help="Run all self-contained checks, including movies"
    )
    parser.add_argument("--list", action="store_true", help="List available checks and exit")
    parser.add_argument("checks", nargs="*", help="Specific test names without .py")
    args = parser.parse_args()
    if args.list:
        print(" ".join(ALL))
        return 0
    if args.full and args.checks:
        parser.error("choose --full or named tests")
    if set(args.checks) - set(ALL):
        parser.error("unknown check, see --list")
    if not APP.is_file():
        parser.error("build the app with npm run build first")
    names = ALL if args.full else (args.checks or CORE)
    env = dict(os.environ)
    out = (
        Path(env["PREVIEW_DIR"]).resolve()
        if env.get("PREVIEW_DIR")
        else Path(mkdtemp(prefix="linewise-"))
    )
    out.mkdir(parents=True, exist_ok=True)
    env["PREVIEW_DIR"] = str(out)
    if args.full:
        env.update(POINT_ALL="1", PAIR_FULL="1")
    fingerprint = sha256(APP.read_bytes()).hexdigest()
    if env.get("STUDIO_URL"):
        # Some tests also import dist directly. Fail explicitly on mixed builds.
        with urlopen(env["STUDIO_URL"], timeout=20) as r:
            if sha256(r.read()).hexdigest() != fingerprint:
                parser.error("STUDIO_URL and dist/Linewise.html differ")
    print("Studio", fingerprint, "·", len(names), "checks", out, flush=True)
    report = {"sha256": fingerprint, "started": datetime.now(timezone.utc).isoformat(), "results": {}}
    results = report["results"]
    for name in names:
        cmd = [sys.executable, "-u", str(TESTS / (name + ".py"))]
        if name == "native_plan":
            cmd.append(str(out / "native-plan.json"))
        before = monotonic()
        log = out / (name + ".log")
        with log.open("w") as f:
            result = subprocess.run(cmd, cwd=ROOT, env=env, stdout=f, stderr=subprocess.STDOUT)
        passed = result.returncode == 0
        duration = round(monotonic() - before, 2)
        print("PASS" if passed else "FAIL", name, duration, "s", flush=True)
        if not passed:
            print(log.read_text(errors="replace")[-1100:], flush=True)
        results[name] = dict(passed=passed, seconds=duration)
        (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    if sha256(APP.read_bytes()).hexdigest() != fingerprint:
        parser.error("build changed during verification")
    failed = [k for k, v in results.items() if not v["passed"]]
    print(len(results) - len(failed), "of", len(results), "checks passed.", out / "report.json")
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
