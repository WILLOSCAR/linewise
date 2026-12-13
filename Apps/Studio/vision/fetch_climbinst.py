"""Optional offline evaluation data only. See the upstream license before use."""

import argparse
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

REPO = "ClimbVision/ClimbInst"
VERSION = "7a0b29a83e7db05caedcab68cbbc41bb28c29840"
HUB = "https://huggingface.co"


def read(url):
    return subprocess.check_output(
        ["curl", "--max-time", "100", "--retry", "2", "--max-filesize", "32000000", "-fsSL", url]
    )


def obtain(target: Path, split: str):
    data = json.loads(read(f"{HUB}/api/datasets/{REPO}/revision/{VERSION}"))
    if data["sha"] != VERSION:
        raise ValueError("Unexpected dataset revision")
    keys = []
    for record in data["siblings"]:
        path = Path(record["rfilename"])
        if (
            len(path.parts) != 3
            or path.parts[0] != split
            or path.parts[1] not in ("images", "annotations")
        ):
            continue
        if split == "validation" and ".rf." not in path.name:
            continue
        if path.suffix.lower() in {".jpg", ".jpeg", ".png", ".json"}:
            keys.append(path)
    if len(keys) != (100 if split == "test" else 242):
        raise ValueError("Missing ClimbInst files")

    def fetch(key: Path):
        dest = target / key
        dest.parent.mkdir(exist_ok=True, parents=True)
        content = (
            dest.read_bytes()
            if dest.exists()
            else read(f"{HUB}/datasets/{REPO}/resolve/{VERSION}/{quote(str(key))}")
        )
        if key.suffix == ".json":
            if not json.loads(content).get("shapes"):
                raise ValueError(f"Missing polygons for {key}")
        elif not content.startswith((b"\xff\xd8", b"\x89PNG")):
            raise ValueError(f"Missing photo for {key}")
        if not dest.exists():
            dest.write_bytes(content)
        return 1

    with ThreadPoolExecutor(4) as pool:
        print(split, sum(pool.map(fetch, keys)), "files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--rf-validation", action="store_true")
    args = parser.parse_args()
    obtain(args.folder, "validation" if args.rf_validation else "test")
