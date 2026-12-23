"""
The best still moments of a home's video, cut like photographs (`pnpm tt:photos`, mkan#170). Real pixels only.

  photo-frames.py <video> <dir> --eye=<photo-eye> [--fill=<photo-fill> --lama=<LaMa.mlmodelc>]
                                                    → <dir>/view-NN.jpg, one JSON line at the end

Three frames a second are looked at by Apple Vision (photo-eye.swift). Out go: frames with a face or a person, title
cards, blurred frames. Each frame left is cut to a 3:4 photo (4:3 when words leave no room for that) away from every word
printed on the video, then ranked by how good it looks, and only different views are kept. When a caption stands across
every cut, its strip alone is painted out by LaMa (photo-fill.swift): never more than a sixth of the photo.
"""
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

KEEP = 18
GRID = (90, 160)  # columns, rows of the map of where words stand
FILL_MAX = 0.17  # of the photo: more than this and too little of it is footage


def eye(tool, files):
    out = []
    for i in range(0, len(files), 150):
        out += json.loads(subprocess.run([tool, *files[i : i + 150]], check=True, capture_output=True, text=True, timeout=300).stdout)
    return out


def words_map(texts):
    m = np.zeros((GRID[1], GRID[0]), np.float32)
    for x, y, w, h in texts:
        # A word's box is often cut short: its neighbours on the line belong to it.
        x0, x1 = int((x - 0.06) * GRID[0]), int(np.ceil((x + w + 0.06) * GRID[0]))
        y0, y1 = int((y - 0.012) * GRID[1]), int(np.ceil((y + h + 0.012) * GRID[1]))
        m[max(0, y0) : y1, max(0, x0) : x1] = 1
    return m


def is_card(img):
    """A logo on a plain ground, or a fade: most of the picture is one flat colour."""
    s = cv2.resize(img, (90, 160), interpolation=cv2.INTER_AREA).astype(np.int16)
    flat = np.abs(s - np.median(s.reshape(-1, 3), axis=0)).max(axis=2) < 7
    return flat.mean() > 0.55 or s.mean() < 28


def cut(grey, words):
    """(y0, y1) in pixels of the best word-free cut: 3:4 first, else 4:3. None = words everywhere."""
    h, w = grey.shape
    detail = np.abs(cv2.Sobel(grey, cv2.CV_32F, 0, 1)).mean(axis=1) + np.abs(cv2.Sobel(grey, cv2.CV_32F, 1, 0)).mean(axis=1)
    total = np.concatenate([[0], np.cumsum(detail)])
    rows = words.max(axis=1)
    for ratio in (4 / 3, 3 / 4):
        tall = min(h, int(w * ratio))
        if tall < w * ratio * 0.98:
            continue
        best = None
        for y in range(0, h - tall + 1, max(1, h // 80)):
            if rows[int(y / h * GRID[1]) : int(np.ceil((y + tall) / h * GRID[1]))].any():
                continue
            off = abs((y + tall / 2) / h - 0.52)
            worth = (total[y + tall] - total[y]) / total[-1] - off * 0.6
            if best is None or worth > best[0]:
                best = (worth, y, y + tall)
        if best:
            return best[1:]
    return None


def least(grey, words):
    """The 3:4 cut with the fewest words in it, and how much of it they cover."""
    h, w = grey.shape
    tall = min(h, int(w * 4 / 3))
    row = words.mean(axis=1)
    part = lambda y: float(row[int(y / h * GRID[1]) : int(np.ceil((y + tall) / h * GRID[1]))].mean())
    y = min(range(0, h - tall + 1, max(1, h // 80)), key=lambda y: part(y) + abs((y + tall / 2) / h - 0.52) * 0.15)
    return (y, y + tall), part(y)


def same_view(a, b):
    """The camera only panned or stepped between them: the middle of one is found somewhere in the other."""
    (ta, pa), (tb, pb) = a, b
    if abs(ta - tb) < 1.2:
        return True
    for x, y in ((pa, pb), (pb, pa)):
        h, w = x.shape
        core = x[int(h * 0.22) : int(h * 0.78), int(w * 0.22) : int(w * 0.78)]
        if y.shape[0] >= core.shape[0] and y.shape[1] >= core.shape[1] and cv2.matchTemplate(y, core, cv2.TM_CCOEFF_NORMED).max() > 0.62:
            return True
    return False


def paint(fill, lama, jobs, folder):
    """[(photo, words, height of the frame, y0, y1)] → the photos with the words' strip painted out; every other pixel stays."""
    args = []
    for i, (img, words, height, y0, y1) in enumerate(jobs):
        whole = cv2.resize(words, (img.shape[1], height), interpolation=cv2.INTER_NEAREST)[y0:y1]
        mask = cv2.GaussianBlur((cv2.dilate(whole, np.ones((9, 9))) * 255).astype(np.uint8), (0, 0), 2)
        names = [str(folder / f"{n}{i}.png") for n in ("photo", "mask", "done")]
        cv2.imwrite(names[0], img)
        cv2.imwrite(names[1], mask)
        args += names
    # One call for all of them: loading the model is most of the time.
    if args:
        subprocess.run([fill, lama, *args], check=True, capture_output=True, text=True, timeout=400)
    return [cv2.imread(f) for f in args[2::3]]


def main(video, folder, tool, fill=None, lama=None):
    d = Path(folder)
    raw = d / "frames"
    raw.mkdir(parents=True, exist_ok=True)
    for f in [*raw.glob("f*.jpg"), *d.glob("view-*.jpg")]:
        f.unlink()
    subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-t", "150", "-vf", "fps=3", "-q:v", "2", str(raw / "f%04d.jpg")], check=True, timeout=180)
    files = sorted(str(f) for f in raw.glob("f*.jpg"))
    if len(files) < 4:
        return {"error": "no moving picture", "views": []}
    seen = eye(tool, files)
    if len(seen) != len(files):
        raise RuntimeError("the eye did not judge every frame")
    out = {"frames": len(files), "people": 0, "cards": 0, "words": 0}
    # A caption stays up while the detector blinks: where words stood in one frame of twelve they count in all of them.
    often = (np.mean([words_map(j.get("text", [])) for j in seen], axis=0) > 0.08).astype(np.float32)
    rows = []
    for j in seen:
        if "error" in j or any(c > 0.35 for c, _ in j["faces"]) or any(c > 0.4 for c, _ in j["people"]):
            out["people"] += 1
            continue
        img = cv2.imread(j["file"])
        if is_card(img):
            out["cards"] += 1
            continue
        g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        words = np.maximum(often, words_map(j["text"]))
        span = cut(g, words)
        j["paint"] = None
        if span is None:
            span, share = least(g, words)
            if not fill or share > FILL_MAX or span[1] - span[0] < g.shape[1] * 1.3:
                out["words"] += 1
                continue
            j["paint"] = words
        part = g[span[0] : span[1]]
        sharp = float(cv2.Laplacian(cv2.resize(part, (360, int(360 * part.shape[0] / part.shape[1]))), cv2.CV_32F).var())
        rows.append((j, span, sharp, part))
    if not rows:
        return {**out, "views": []}
    mid = float(np.median([r[2] for r in rows]))
    rows = [r for r in rows if r[2] > mid * 0.7]
    rows.sort(key=lambda r: -(r[0]["score"] - (0.2 if r[0]["paint"] is not None else 0) + min(r[2] / mid, 2) * 0.1 + (0.15 if r[1][1] - r[1][0] > r[3].shape[1] else 0)))
    kept = []
    for j, span, sharp, part in rows:
        look = (int(Path(j["file"]).stem[1:]) / 3, cv2.resize(cv2.GaussianBlur(part, (0, 0), 5), (72, 96 if part.shape[0] > part.shape[1] else 54)))
        if not any(same_view(look, k[1]) for k in kept):
            kept.append((j, look, span))
        if len(kept) == KEEP:
            break
    kept.sort(key=lambda k: k[0]["file"])
    cuts = []
    for j, _, (y0, y1) in kept:
        frame = cv2.imread(j["file"])
        cuts.append((frame[y0:y1], j["paint"], frame.shape[0], y0, y1))
    painted = iter(paint(fill, lama, [c for c in cuts if c[1] is not None], raw))
    views = []
    for n, ((j, _, _), c) in enumerate(zip(kept, cuts), 1):
        img = c[0] if c[1] is None else next(painted)
        wide = img.shape[1] > img.shape[0]
        size = (1440, 1080) if wide else (1080, 1440)
        img = cv2.resize(img, size, interpolation=cv2.INTER_LANCZOS4)
        file = d / f"view-{n:02d}.jpg"
        cv2.imwrite(str(file), img, [cv2.IMWRITE_JPEG_QUALITY, 95])
        views.append({"n": n, "t": round((int(Path(j["file"]).stem[1:]) - 0.5) / 3, 2), "file": str(file), "wide": wide, "filled": j["paint"] is not None, "score": round(j["score"], 3)})
    for f in [*raw.glob("f*.jpg"), *raw.glob("*.png")]:
        f.unlink()
    # The finished cut is looked at again, twice the size: someone far away in the yard is found only here.
    good = []
    for v, j in zip(views, eye(tool, [v["file"] for v in views])):
        if "error" in j or j["faces"] or any(c > 0.25 for c, _ in j["people"]):
            out["people"] += 1
        else:
            good.append({**v, "n": len(good) + 1})
    return {**out, "views": good}


if __name__ == "__main__":
    opt = {k: v for k, v in (a[2:].split("=", 1) for a in sys.argv[3:])}
    print(json.dumps(main(sys.argv[1], sys.argv[2], opt["eye"], opt.get("fill"), opt.get("lama"))))
