"""Optional download for reproduction only. Uses public data and verifies SHA-256."""

import argparse
import hashlib
import io
import json
import subprocess
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

ORIGIN = (
    "https://www.kaggle.com/api/v1/datasets/download/tomasslama/indoor-climbing-gym-hold-segmentation/"
)


def fetch(root: Path, key: str, digest: str):
    dest = root / key.replace("/", "-")
    if dest.exists():
        data = dest.read_bytes()
    else:
        data = subprocess.check_output(
            ["curl", "--max-time", "100", "--retry", "2", "-fsSL", ORIGIN + quote(key, safe="")]
        )
        if data.startswith(b"PK"):
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                files = [
                    p
                    for p in archive.infolist()
                    if Path(p.filename).name == dest.name.split("/")[-1]
                    or Path(p.filename).name == Path(key).name
                ]
                if len(files) != 1 or files[0].file_size > 10_000_000:
                    raise ValueError(f"Unexpected Kaggle archive for {key}")
                data = archive.read(files[0])
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Source differs from Kaggle v4 for {key}")
    if not dest.exists():
        dest.write_bytes(data)
    return key


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    args = parser.parse_args()
    args.data.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(Path(__file__).with_name("kaggle-v4.json").read_text())
    with ThreadPoolExecutor(3) as pool:
        for source in pool.map(lambda k: fetch(args.data, k, manifest[k]), manifest):
            print("Verified", source)
