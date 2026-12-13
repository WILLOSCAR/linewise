"""Read Tomáš Sláma's VIA masks (Kaggle v4). Never use demo ground truth at runtime."""

import json
from pathlib import Path

import cv2
import numpy as np

# Split by photograph. Keep the dense wall out of the training set, too.
HOLDOUT = {"bh-phone-126", "bh-0689", "sm-082", "bh-0074"}


def records(directory, training):
    root = Path(directory)
    for file in sorted(root.glob("*-annotation.json")):
        group = file.name.removesuffix("-annotation.json")
        items = json.loads(file.read_text())["_via_img_metadata"].values()
        for item in items:
            name = group + "-" + item["filename"]
            if len(item["regions"]) < 10 or ((name[:-4] in HOLDOUT) == training):
                continue
            image = cv2.imread(str(root / name))
            if image is None:
                raise ValueError("Need " + name)
            if group == "bh-phone":
                # VIA labels are in oriented, half resolution phone coordinates.
                image = cv2.resize(image, (1125, 2000), interpolation=cv2.INTER_AREA)
            regions = []
            for r in item["regions"]:
                s, a = r["shape_attributes"], r["region_attributes"]
                poly = np.array((s["all_points_x"], s["all_points_y"]), np.int32).T.copy()
                regions.append((poly, a["hold_type"], a.get("route_id")))
            yield name[:-4], image[:, :, ::-1].copy(), regions


def masks(image, regions):
    h, w = image.shape[:2]
    full, core, volume = [np.zeros((h, w), np.uint8) for _ in range(3)]
    for poly, kind, _ in regions:
        if kind == "volume":
            cv2.fillPoly(volume, [poly], 255)
            continue
        cv2.fillPoly(full, [poly], 255)
        x, y, width, height = cv2.boundingRect(poly)
        patch = np.zeros((height + 2, width + 2), np.uint8)
        cv2.fillPoly(patch, [poly - (x - 1, y - 1)], 255)
        d = cv2.distanceTransform(patch, cv2.DIST_L2, 3)
        view = core[y : y + height, x : x + width]
        np.maximum(
            view,
            ((d[1:-1, 1:-1] > 0.22 * d.max()) * 255).astype(np.uint8)[: view.shape[0], : view.shape[1]],
            out=view,
        )
    return cv2.merge([full, core, volume])
