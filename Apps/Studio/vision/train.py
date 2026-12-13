"""Small U-Net trained locally on the labelled subset. No PyTorch runtime in the app."""

import argparse
import random
import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import torch
from dataset import masks, records
from torch import nn
from torch.nn import functional as F

SIZE = 224


def block(a, b, stride=1):
    return nn.Sequential(
        nn.Conv2d(a, b, 3, stride, 1, bias=False),
        nn.BatchNorm2d(b),
        nn.ReLU(),
        nn.Conv2d(b, b, 3, 1, 1, bias=False),
        nn.BatchNorm2d(b),
        nn.ReLU(),
    )


def join(a, b):
    return torch.cat((a, F.interpolate(b, scale_factor=2, mode="nearest")), 1)


class Segmentation(nn.Module):
    def __init__(self):
        super().__init__()
        from torchvision.models import MobileNet_V3_Small_Weights, mobilenet_v3_small

        base = mobilenet_v3_small(weights=MobileNet_V3_Small_Weights.IMAGENET1K_V1)
        layers = base.features
        self.a, self.b, self.c = layers[:1], layers[1:2], layers[2:4]
        self.d, self.e = layers[4:9], layers[9:12]
        self.d2, self.c2 = block(144, 48), block(72, 32)
        self.b2, self.a2 = block(48, 24), block(40, 16)
        self.output = nn.Sequential(nn.Conv2d(16, 12, 1), nn.PixelShuffle(2))

    def forward(self, x):
        a = self.a(x)
        b = self.b(a)
        c = self.c(b)
        d = self.d(c)
        d = self.d2(join(d, self.e(d)))
        c = self.c2(join(c, d))
        b = self.b2(join(b, c))
        return self.output(self.a2(join(a, b)))


def sample(data, seed):
    rng = random.Random(seed)
    image, target, centers = rng.choice(data)
    h, w = image.shape[:2]
    scale = 2 ** rng.uniform(-2.2, -0.15)
    x, y = rng.choice(centers) if rng.random() < 0.6 else (rng.randrange(w), rng.randrange(h))
    x = float(np.clip(x + rng.uniform(-75, 75) / scale, 0.35 * SIZE / scale, w - 0.35 * SIZE / scale))
    y = float(np.clip(y + rng.uniform(-75, 75) / scale, 0.35 * SIZE / scale, h - 0.35 * SIZE / scale))
    m = cv2.getRotationMatrix2D((x, y), rng.uniform(-22, 22), scale)
    m[:, 2] += (SIZE / 2 - x, SIZE / 2 - y)
    if rng.random() < 0.5:
        m[0] *= -1
        m[0, 2] += SIZE

    def crop(a):
        return cv2.warpAffine(a, m, (SIZE, SIZE), borderMode=cv2.BORDER_REFLECT)

    im, truth = crop(image), crop(target)
    if rng.random() < 0.65:
        im = cv2.GaussianBlur(im, (3, 3), rng.uniform(0.35, 1.2))
    if rng.random() < 0.7:
        im = im[:, :, rng.sample([0, 1, 2], 3)]
    if rng.random() < 0.2:
        im = 255 - im
    sat = rng.uniform(0.45, 1.65)
    light = rng.uniform(0.76, 1.35)
    bias = rng.uniform(-25, 25)
    mat = np.full((3, 4), light * (1 - sat) / 3, np.float32)
    mat[:3, :3] += np.eye(3) * light * sat
    mat[:, 3] = [bias + rng.uniform(-9, 9) for _ in range(3)]
    im = cv2.transform(im, mat)
    return np.concatenate([im, truth], axis=2)


def export(model, output):
    model = nn.Sequential(model.cpu().eval(), nn.Sigmoid())
    torch.onnx.export(
        model,
        (torch.zeros(1, 3, 384, 384),),
        output,
        opset_version=17,
        input_names=["image"],
        output_names=["masks"],
        dynamic_axes={k: {2: "h", 3: "w"} for k in ("image", "masks")},
        dynamo=False,
    )


def train(args):
    cv2.setNumThreads(1)
    torch.manual_seed(17)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model = Segmentation()
    if args.checkpoint:
        model.load_state_dict(torch.load(args.checkpoint, map_location="cpu", weights_only=True))
        export(model, args.output)
        return
    model.to(device)
    data = [
        (image, masks(image, labels), [p.mean(0) for p, _, _ in labels])
        for _, image, labels in records(args.data, True)
    ]
    print(device, len(data), "frames", sum(p.numel() for p in model.parameters()), "parameters")
    blocks = list(model.children())
    opt = torch.optim.AdamW(
        [{"params": nn.ModuleList(group).parameters()} for group in (blocks[:5], blocks[5:])],
        weight_decay=0.001,
    )
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=[0.00035, 0.0025], total_steps=args.steps, pct_start=0.08
    )
    weight = torch.tensor([1.0, 0.65, 0.32], device=device)
    start = time.time()
    with ThreadPoolExecutor(4) as pool:

        def batch(i):
            return [pool.submit(sample, data, i * args.batch + j) for j in range(args.batch)]

        pending = batch(0)
        for i in range(args.steps):
            inp = torch.from_numpy(np.stack([f.result() for f in pending])).to(device)
            pending = batch(i + 1)
            rgb, y = (inp.permute(0, 3, 1, 2).float() / 255).chunk(2, dim=1)
            logits = model((rgb - 0.45) * 4)
            prob = logits.sigmoid()
            dims = (0, 2, 3)
            dice = 1 - (2 * (prob * y).sum(dims) + 1) / ((prob + y).sum(dims) + 1)
            loss = F.binary_cross_entropy_with_logits(logits, y, reduction="none").mean(dims)
            loss = ((loss + 0.6 * dice) * weight).sum()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            scheduler.step()
            if i % 100 == 0 or i + 1 == args.steps:
                print(
                    i,
                    round(loss.item(), 4),
                    dice.detach().cpu().numpy().round(3),
                    round(time.time() - start, 1),
                )
            if (i + 1) % 500 == 0 or i + 1 == args.steps:
                torch.save(model.state_dict(), f"step-{i + 1}.pt")
    export(model, args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=".")
    parser.add_argument("--output", default="holds.onnx")
    parser.add_argument("--steps", type=int, default=3000)
    parser.add_argument("--batch", type=int, default=12)
    parser.add_argument("--checkpoint")
    train(parser.parse_args())
