"""
The finish of the second photo engine (`pnpm tt:photos --engine=2`, mkan#170): Airbnb's public photo rules put on
photos made from the video. "Without tilting the lens up or down", straightened, natural light, never over-processed.

  photo-polish.py --lc=<lightcraft-cli> <photo.jpg> …   each photo developed in place; one JSON line at the end

LightCraft (storytold, Apache-2.0, runs here without a window) does the picture work; this file measures how far the
walls lean and picks the smallest correction that stands them up. It moves and lights the pixels of the footage and
never paints one: an edge the correction leaves empty is cropped away.
"""
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

VERTICAL = (-30, -20, -10, 10, 20, 30)
ROTATE = (-3, -2, -1, 1, 2, 3)
GAIN = 0.15  # degrees a correction must win before it is worth making


def lean(img):
    """(how far the long near-upright lines lean in degrees, how many there are), or None: nothing upright to go by."""
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    s = 1000 / max(g.shape)
    lines = cv2.createLineSegmentDetector().detect(cv2.resize(g, None, fx=s, fy=s))[0]
    if lines is None:
        return None
    v = lines[:, 0]
    dx, dy = v[:, 2] - v[:, 0], v[:, 3] - v[:, 1]
    size = np.hypot(dx, dy)
    a = np.abs(np.degrees(np.arctan2(dx * np.sign(dy + 1e-6), np.abs(dy))))
    ok = (a < 14) & (size > min(g.shape) * s * 0.1)
    if ok.sum() < 6:
        return None
    o = np.argsort(a[ok])
    c = np.cumsum(size[ok][o])
    return float(a[ok][o][np.searchsorted(c, c[-1] / 2)]), int(ok.sum())


def render(lc, src, out, **sets):
    args = [lc, "render", src, "-o", out, "--quality", "93"]
    for k, v in sets.items():
        args += ["--set", f"{k.replace('__', '.')}={v}"]
    subprocess.run(args, check=True, capture_output=True, text=True, timeout=60)
    pic = cv2.imread(out)
    if pic is None:
        raise RuntimeError(f"LightCraft wrote no picture for {src}")
    return pic


@lru_cache(maxsize=None)
def cover_scale(lc, w, h, vertical, rotate):
    """The smallest enlargement that leaves no empty edge, found once on a plain grey card. None = there is none."""
    with tempfile.TemporaryDirectory() as d:
        card = os.path.join(d, "card.png")
        cv2.imwrite(card, np.full((h // 4, w // 4, 3), 128, np.uint8))
        for scale in range(100, 131, 3):
            got = render(lc, card, os.path.join(d, "out.png"), geometry__vertical=vertical, geometry__rotate=rotate, geometry__scale=scale)
            if np.abs(got.astype(int) - 128).max() <= 12:
                return scale
    return None


def polish(lc, file):
    img = cv2.imread(file)
    if img is None:
        raise RuntimeError(f"cannot read {file}")
    h, w = img.shape[:2]
    first = lean(img)
    best = (first[0] if first else None, 0, 0, 100)
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "p.jpg")
        # The corrections are tried on a small copy: the angle is the same and each try is several times faster.
        tiny = os.path.join(d, "tiny.jpg")
        cv2.imwrite(tiny, cv2.resize(img, None, fx=1000 / max(h, w), fy=1000 / max(h, w), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 95])

        def tries(moves):
            nonlocal best
            for v, r in moves:
                scale = cover_scale(lc, w, h, v, r)
                if scale is None:
                    continue
                now = lean(render(lc, tiny, out, geometry__vertical=v, geometry__rotate=r, geometry__scale=scale))
                # Lines lost to the crop must not make the rest look straight.
                if now and now[1] >= first[1] * 0.6 and now[0] < best[0] - GAIN:
                    best = (now[0], v, r, scale)

        if first and first[0] > 0.4:
            tries([(v, 0) for v in VERTICAL])
            tries([(best[1], r) for r in ROTATE])
        mid = float(np.median(cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[..., 0]))
        light = round(float(np.clip(np.log2(150 / max(mid, 60)) * 0.5, -0.1, 0.45)), 2)
        # Windows pulled back, corners opened, a little colour. Small on purpose: the room must look as it does.
        render(lc, file, out, geometry__vertical=best[1], geometry__rotate=best[2], geometry__scale=best[3], light__exposure=light,
               light__highlights=-35, light__shadows=22, color__vibrance=8, detail__sharpenAmount=30, detail__sharpenMasking=60)
        done = f"{file}.tmp.jpg"
        Path(done).write_bytes(Path(out).read_bytes())
        os.replace(done, file)
    r2 = lambda x: None if x is None else round(x, 2)
    return {"file": file, "before": r2(first[0] if first else None), "lean": r2(best[0]), "vertical": best[1], "rotate": best[2], "scale": best[3], "light": light}


if __name__ == "__main__":
    tool = next(a[5:] for a in sys.argv[1:] if a.startswith("--lc="))
    with ThreadPoolExecutor(3) as pool:
        print(json.dumps([*pool.map(lambda f: polish(tool, f), [a for a in sys.argv[1:] if not a.startswith("--")])]))
