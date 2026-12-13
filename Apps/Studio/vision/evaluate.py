"""Compare real masks and recovered polygons with held-out VIA annotations."""

import argparse
import hashlib
import json
import subprocess
import tempfile
from collections import Counter
from itertools import combinations
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from dataset import records


def iou(a, b):
    intersect, union = np.count_nonzero(a & b), np.count_nonzero(a | b)
    return intersect / max(1, union)


def route_metrics(annotations, mapping, result):
    # Compare unordered pairs, so route IDs and color names need not agree.
    # Missing IDs are unlabelled, not a shared "unknown" route.
    ids = {i: annotations[j] for i, j in mapping.items() if annotations[j] is not None}
    if not ids:
        return
    proposals = [set(line["ids"]) for line in result["lines"]]
    pairs = set(combinations(ids, 2))
    same = {(a, b) for a, b in pairs if ids[a] == ids[b]}
    linked = {(a, b) for a, b in pairs if any({a, b} <= route for route in proposals)}
    correct = len(same & linked)
    print(
        "  matched annotated holds",
        len(ids),
        "same-route pairs TP/predicted/labelled",
        correct,
        len(linked),
        len(same),
        "P/R",
        round(correct / max(len(linked), 1), 3),
        round(correct / max(len(same), 1), 3),
    )
    # End-to-end coverage additionally counts missed holds and extra predictions.
    # This oracle-best proposal per route is a diagnostic, not top-1 accuracy.
    groups = Counter(v for v in annotations if v is not None)
    scores = []
    for label, total in groups.items():
        if total < 2:
            continue
        targets = {i for i, value in ids.items() if value == label}
        scores.append(max((len(targets & p) / (total + len(p - targets)) for p in proposals), default=0))
    if scores:
        print("  labelled routes", len(scores), "mean best Jaccard", round(float(np.mean(scores)), 3))


def climbinst(directory, rf_validation=False, unique=False):
    """Evaluation only. Its one class includes geometric volumes."""
    root = Path(directory)
    mask = "*.rf.*" if rf_validation else "*"
    expected_count = 121 if rf_validation else 50
    images = {
        p.stem: p for p in (root / "images").glob(mask) if p.suffix.lower() in {".jpg", ".png", ".jpeg"}
    }
    annotations = sorted((root / "annotations").glob(mask + ".json"))
    if len(annotations) != expected_count or set(images) != {p.stem for p in annotations}:
        raise ValueError(f"Expected {expected_count} matching images and annotations")
    seen = set()
    for file in annotations:
        if unique:
            digest = hashlib.sha256(images[file.stem].read_bytes()).digest()
            if digest in seen:
                continue
            seen.add(digest)
        data = json.loads(file.read_text())
        image = cv2.imread(str(images[file.stem]))
        expected = (data["imageHeight"], data["imageWidth"])
        if image.shape[:2] != expected:
            image = cv2.imread(str(images[file.stem]), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION)
        if image.shape[:2] != expected:
            raise ValueError(f"Annotation size differs from {file.name}")
        regions = [(np.asarray(shape["points"]), "hold", None) for shape in data["shapes"]]
        yield file.stem, image[:, :, ::-1].copy(), regions


def evaluate(
    model_path,
    dataset,
    size,
    out=None,
    training=False,
    joint=False,
    second=0,
    browser=None,
    rf_validation=False,
    unique=False,
):
    model = None if browser else ort.InferenceSession(model_path)
    digest = hashlib.sha256(Path(model_path).read_bytes()).hexdigest()[:12]
    totals = np.zeros(3, dtype=int)
    if out:
        Path(out).mkdir(parents=True, exist_ok=True)
    if training:
        print("Diagnostic training data only. Exclude these numbers from held-out results.")
    joint = joint or rf_validation
    dataset_iter = climbinst(dataset, rf_validation, unique) if joint else records(dataset, training)
    scores = []
    for name, image, labels in dataset_iter:
        h, w = image.shape[:2]
        a, b = [max(1, round(n * size / max(w, h) / 32)) * 32 for n in [w, h]]
        rgb = cv2.resize(image, (a, b), interpolation=cv2.INTER_AREA)
        if browser:
            result = json.loads(Path(browser, name + ".json").read_text())
            if result.get("model") != digest or result.get("resolution") != size:
                raise ValueError("Different model or resolution in browser output")
            actual_w, actual_h = result["width"], result["height"]
            if abs(actual_w / actual_h - w / h) > 0.01:
                raise ValueError("Orientation differs for " + name)
            if not joint:
                result["holds"] = [p for p in result["holds"] if p["source"] != "volume"]
            for hold in result["holds"]:
                for pt in [hold, *hold["poly"]]:
                    pt["x"] *= a / actual_w
                    pt["y"] *= b / actual_h
                hold["radius"] *= a / actual_w
        else:
            logits = model.run(
                None, {"image": (rgb.astype(np.float32).transpose(2, 0, 1)[None] / 255 - 0.45) * 4}
            )[0]
            if second:
                small = [max(1, round(n * second / max(w, h) / 32)) * 32 for n in (w, h)]
                flipped = cv2.flip(cv2.resize(image, tuple(small), interpolation=cv2.INTER_AREA), 1)
                tensor = (flipped.astype(np.float32).transpose(2, 0, 1)[None] / 255 - 0.45) * 4
                other = model.run(None, {"image": tensor})[0][0]
                for i, layer in enumerate(other):
                    logits[0, i] *= 0.58
                    logits[0, i] += cv2.resize(layer[:, ::-1], (a, b)) * 0.42
            with tempfile.TemporaryDirectory() as scratch:
                root = Path(scratch)
                cv2.cvtColor(rgb, cv2.COLOR_RGB2RGBA).tofile(root / "rgb.bin")
                logits.tofile(root / "mask.bin")
                script = Path(__file__).with_name("instances.mjs")
                result = json.loads(
                    subprocess.check_output(
                        ["node", str(script), scratch, str(a), str(b), "joint" if joint else "holds"]
                    )
                )

        def raster(points):
            mask = np.zeros((b, a), dtype=np.uint8)
            cv2.fillPoly(mask, [np.rint(points).astype(np.int32)], 1)
            return mask

        gt = [raster(p * [a / w, b / h]) for p, kind, _ in labels if kind == "hold"]
        pred = [raster([(v["x"], v["y"]) for v in o["poly"]]) for o in result["holds"]]

        def box(p):
            x, y, w, h = cv2.boundingRect(p)
            return (x, y, x + w, y + h)

        boxes = [box(p) for p in gt]
        matches = []
        for i, p in enumerate(pred):
            x, y, x2, y2 = box(p)
            for j, (u, v, u2, v2) in enumerate(boxes):
                if x >= u2 or y >= v2 or x2 <= u or y2 <= v:
                    continue
                box_slice = np.s_[min(y, v) : max(y2, v2), min(x, u) : max(x2, u2)]
                score = iou(p[box_slice], gt[j][box_slice])
                if score >= 0.5:
                    matches.append((score, i, j))
        used, found, mapping = set(), set(), {}
        for score, i, j in sorted(matches, reverse=True):
            if i not in used and j not in found:
                used.add(i)
                found.add(j)
                mapping[result["holds"][i]["id"]] = j
        y = np.maximum.reduce(gt)
        seg = np.maximum.reduce(pred) if pred else y * 0
        hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
        baseline = (hsv[:, :, 1] > 95) & (hsv[:, :, 2] > 65)
        print(
            name,
            "matched/predicted/annotated",
            len(found),
            len(pred),
            len(gt),
            "mask IoU",
            round(iou(seg, y), 3),
            "color only",
            round(iou(baseline, y), 3),
            "groups",
            [(l["color"], len(l["ids"])) for l in result["lines"][:8]],
        )
        annotations = [route for _, kind, route in labels if kind == "hold"]
        route_metrics(annotations, mapping, result)
        totals += [len(found), len(pred), len(gt)]
        scores.append((iou(seg, y), iou(baseline, y)))
        if out:
            # The centre of the largest inscribed circle lies on the plastic,
            # even for crescent-shaped masks. Include missed holds. These probes
            # are generated only in the external evaluation, never the app.
            probes = []
            for label, raster_box, region_mask in zip(annotations, boxes, gt):
                if label is None:
                    continue
                x, t, right, bottom = raster_box
                patch = np.pad(region_mask[t:bottom, x:right], 1)
                distance = cv2.distanceTransform(patch, cv2.DIST_L2, 5)
                v, u = np.unravel_index(distance.argmax(), distance.shape)
                probes.append({"label": label, "x": (x + u - 0.5) / a, "y": (t + v - 0.5) / b})
            Path(out, name + ".json").write_text(
                json.dumps(
                    {
                        # Keep the original image coordinates for downstream
                        # route diagnostics. The raster used for IoU can differ
                        # slightly in aspect ratio when rounding to stride 32.
                        **(
                            json.loads(Path(browser, name + ".json").read_text())
                            if browser
                            else {**result, "width": a, "height": b}
                        ),
                        "route_labels": {i: annotations[j] for i, j in mapping.items()},
                        "route_probes": probes,
                        "route_totals": Counter(label for label in annotations if label is not None),
                    }
                )
            )
    print(len(scores), "images, mean instance-union IoU vs color-only", np.mean(scores, axis=0).round(4))
    matched, proposed, annotated = totals
    print(
        "Total TP / predicted / annotated",
        *totals,
        "P/R",
        round(matched / max(proposed, 1), 4),
        round(matched / max(annotated, 1), 4),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model")
    parser.add_argument("data")
    parser.add_argument("--out")
    parser.add_argument("--size", type=int, default=1280)
    parser.add_argument("--training", action="store_true", help="diagnostics only")
    parser.add_argument(
        "--climbinst", action="store_true", help="test split with volumes, no route annotations"
    )
    parser.add_argument(
        "--second", type=int, default=1024, help="secondary reflected pass at this long edge"
    )
    parser.add_argument("--browser", help="captured results from tests/read_images.py")
    parser.add_argument(
        "--rf-validation", action="store_true", help="121 files with .rf. in ClimbInst validation/"
    )
    parser.add_argument(
        "--unique",
        action="store_true",
        help="retain the lexicographically first annotation per image SHA-256 in ClimbInst",
    )
    args = parser.parse_args()
    evaluate(
        args.model,
        args.data,
        args.size,
        args.out,
        args.training,
        args.climbinst,
        args.second,
        args.browser,
        args.rf_validation,
        args.unique,
    )
