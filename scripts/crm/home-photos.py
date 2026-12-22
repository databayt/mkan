"""
The picture half of `pnpm tt:photos` (scripts/crm/tiktok-photos.ts): a broker's walkthrough video in,
honest stills out. Every pixel comes from the video. Nothing is generated.

  home-photos.py views   <video> <dir> --ocr=<bin> [--max=24]   candidate frames + views.json
  home-photos.py compose <video> <dir> --ocr=<bin> --at=<t,t>   clean, widened photos + compose.json

A broker's price, phone and logo stay still on the screen while the camera moves, so what is behind them is
visible a moment earlier or later. `compose` lines those neighbouring frames up with the chosen one
(SIFT + RANSAC, with the overlays masked out), fills the covered parts from them, and extends the sides of
the upright frame with what the camera saw when it turned. A part no neighbour shows is cropped away, or the
frame is refused. It is never painted.
"""
import json
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

FPS = 6            # frames kept per second of video
REACH_S = 4.0      # how far either side of a frame its neighbours may lie
DEBUG = ""         # --debug=<dir>: every composed canvas, uncovered parts in pink
DENSE = 12         # frames a second followed around a chosen moment: a turning phone outruns 6
SEAM_MAX = 13.0    # mean colour difference (0-255) allowed where a neighbour meets the base frame

BREAK_MAX = 32.0   # the same for the worst 24 rows of a join: clean joins measured 17-31, broken lines 36-127
STRETCH_MAX = 1.6  # a view far to the side is pulled out like rubber when laid flat: past this it looks smeared
SPECK_MAX = 22.0   # the last specks of a letter: joins of 25-29 left ghosts on plain walls


def load(video: str):
    """Every (fps / FPS)th frame as JPEG bytes: a minute of video stays under ~100 MB."""
    cap = cv2.VideoCapture(video)
    rate = cap.get(cv2.CAP_PROP_FPS) or 30
    step = max(1, round(rate / FPS))
    frames, i = [], 0
    while True:
        if not cap.grab():
            break
        if i % step == 0:
            ok, f = cap.retrieve()
            if ok:
                h, w = f.shape[:2]
                if w > 720 and h >= w:
                    f = cv2.resize(f, (720, round(h * 720 / w)), interpolation=cv2.INTER_AREA)
                elif w > 1280:
                    f = cv2.resize(f, (1280, round(h * 1280 / w)), interpolation=cv2.INTER_AREA)
                frames.append((i / rate, cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, 96])[1]))
        i += 1
    cap.release()
    return frames


def save(path, pic, quality=None):
    """cv2.imwrite answers False on a full disk and says nothing: here that ends the run."""
    if not cv2.imwrite(str(path), pic, [cv2.IMWRITE_JPEG_QUALITY, quality] if quality else []):
        raise OSError(f"could not write {path} (is the disk full?)")


def img(frames, i):
    return cv2.imdecode(frames[i][1], cv2.IMREAD_COLOR)


def read_text(ocr: str, paths):
    """Apple Vision text boxes per image; a frame Vision cannot read raises (fail closed)."""
    out = {}
    for k in range(0, len(paths), 40):
        chunk = [str(p) for p in paths[k:k + 40]]
        out.update(json.loads(subprocess.run([ocr, "--boxes", *chunk], check=True, capture_output=True, text=True, timeout=300).stdout))
    return out


def still_edges(frames):
    """Edges that hold the same place through the video: logos, stickers and captions (a moving camera moves the rest)."""
    pick = np.linspace(0, len(frames) - 1, min(48, len(frames))).astype(int)
    acc = None
    for i in pick:
        g = cv2.GaussianBlur(cv2.cvtColor(img(frames, i), cv2.COLOR_BGR2GRAY), (3, 3), 0)
        e = (cv2.Canny(g, 60, 160) > 0).astype(np.float32)
        e = cv2.dilate(e, np.ones((3, 3), np.uint8))
        acc = e if acc is None else acc + e
    m = ((acc / len(pick)) > 0.5).astype(np.uint8)
    k = max(9, m.shape[1] // 40) | 1
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    for c in range(1, n):
        if st[c, cv2.CC_STAT_AREA] < 60:
            m[lab == c] = 0
    m = cv2.dilate(m, np.ones((k, k), np.uint8))
    return letters(frames, pick, m)


def letters(frames, pick, rough):
    """The overlay's own pixels, stroke by stroke: they keep one colour while the room behind them changes. A
    stroke is narrow, so the smallest camera move shows what it hides. Where no such pixels stand out (a
    see-through logo, a caption that comes and goes), the rough area stays masked whole."""
    stack = np.stack([cv2.GaussianBlur(img(frames, i), (3, 3), 0) for i in pick]).astype(np.int16)
    mid = np.median(stack, 0)
    held = (np.abs(stack - mid).max(3) < 26).mean(0) >= 0.85
    held = cv2.morphologyEx(held.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    fine = cv2.dilate(held, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    n, lab = cv2.connectedComponents(rough)
    out = np.zeros_like(rough)
    for c in range(1, n):
        here = lab == c
        out[here] = fine[here] if held[here].mean() > 0.05 else 1
    return out


def overlay_mask(shape, boxes, still):
    """1 where something was added on top of the video: text lines with a margin for their plate, and still edges."""
    h, w = shape[:2]
    m = still.copy()
    for b in boxes:
        if len("".join(c for c in (b.get("text") or "") if c.isalnum())) < 2:
            continue
        pad = max(8, b["h"] * h * 0.22)
        x0, y0 = int(b["x"] * w - pad), int(b["y"] * h - pad)
        x1, y1 = int((b["x"] + b["w"]) * w + pad), int((b["y"] + b["h"]) * h + pad)
        y0, y1, x0, x1 = max(0, y0), min(h, y1), max(0, x0), min(w, x1)
        if still[y0:y1, x0:x1].mean() < 0.25:  # not among the overlays already known stroke by stroke
            m[y0:y1, x0:x1] = 1
    return m


def sharpness(f, mask):
    g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
    s = 288 / g.shape[1]
    g = cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    keep = cv2.resize(mask, (g.shape[1], g.shape[0]), interpolation=cv2.INTER_NEAREST) == 0
    keep = cv2.erode(keep.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    if keep.sum() < 500:
        return 0.0, 0.0
    lap = cv2.Laplacian(g, cv2.CV_32F)
    px = g[keep]
    return float(lap[keep].var()), float(((px < 12) | (px > 248)).mean())


def features(f, mask, sift):
    g = cv2.createCLAHE(2.0, (8, 8)).apply(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY))
    return sift.detectAndCompute(g, ((mask == 0) * 255).astype(np.uint8))


def plain_turn(H):
    """A warp a hand-held camera can make: bounded zoom and tilt, no folding."""
    s = np.sqrt(abs(np.linalg.det(H[:2, :2] / H[2, 2])))
    return 0.6 < s < 1.7 and abs(H[2, 0] / H[2, 2]) < 1.6e-3 and abs(H[2, 1] / H[2, 2]) < 1.6e-3


def step(ka, da, kb, db):
    """Homography from frame a to the frame next to it, or None when they do not agree."""
    if da is None or db is None or len(ka) < 12 or len(kb) < 12:
        return None
    good = [m for m, n in (p for p in cv2.BFMatcher().knnMatch(da, db, k=2) if len(p) == 2) if m.distance < 0.75 * n.distance]
    if len(good) < 14:
        return None
    H, ok = cv2.findHomography(np.float32([ka[m.queryIdx].pt for m in good]), np.float32([kb[m.trainIdx].pt for m in good]), cv2.RANSAC, 3.0)
    return H if H is not None and ok.sum() >= 12 and ok.mean() >= 0.4 else None


def same_moment(im, frames, t) -> bool:
    """Is this the picture that reading the video in order gave for this time? A jump can land elsewhere."""
    k = int(np.argmin([abs(x - t) for x, _ in frames]))
    look = lambda i: cv2.resize(cv2.GaussianBlur(cv2.cvtColor(i, cv2.COLOR_BGR2GRAY), (0, 0), 6), (24, 40)).astype(np.float32)
    here = look(im)
    return min(float(np.abs(here - look(img(frames, j))).mean()) for j in range(max(0, k - 1), min(len(frames), k + 2))) < 9


def seekable(video: str, out: Path, frames, rate, ats) -> str:
    """Some phones' HEVC sends every jump to the first frame, without an error. Such a video is copied once
    into a form that jumps exactly."""
    cap = cv2.VideoCapture(video)
    for at in ats:
        cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, round(at * rate)))
        ok, im = cap.read()
        if not ok or not same_moment(im, frames, at):
            break
    else:
        return video
    copy = out / "seek.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", video, "-an", "-vf", "scale='min(720,iw)':-2", "-r", f"{rate:.6f}", "-c:v", "libx264",
                    "-preset", "ultrafast", "-crf", "10", "-g", "10", "-bf", "0", "-pix_fmt", "yuv420p", str(copy)], check=True, timeout=300)
    return str(copy)


def follow(cap, rate, at, frames, boxes, still, sift):
    """The frames around one moment with the homography that takes each to it, chained frame by frame."""
    gap = max(1, round(rate / DENSE))
    mid = round(at * rate)
    reach = int(REACH_S * rate / gap)
    times = np.array([t for t, _ in frames])
    first = max(0, mid - reach * gap)
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    got = {}
    for f in range(first, mid + reach * gap + 1):
        if not cap.grab():
            break
        if (f - mid) % gap:
            continue
        ok, im = cap.retrieve()
        if not ok:
            break
        ref = img(frames, 0)
        if im.shape != ref.shape:
            im = cv2.resize(im, (ref.shape[1], ref.shape[0]), interpolation=cv2.INTER_AREA)
        # Text was read six times a second: a frame in between is covered by what either side of it shows.
        near = np.where(np.abs(times - f / rate) <= 1 / FPS + 0.02)[0]
        mask = still.copy()
        for k in near:
            mask |= overlay_mask(im.shape, boxes[k], still)
        got[(f - mid) // gap] = (im, mask, f / rate)
    if 0 not in got or not same_moment(got[0][0], frames, at):
        return None, []
    out = []
    for way in (1, -1):
        H, k = np.eye(3), 0
        im, mask, _ = got[0]
        prev = features(im, mask, sift)
        miss = 0
        while k + way in got and miss < 2:
            k += way
            im, mask, t = got[k]
            cur = features(im, mask, sift)
            h = step(*cur, *prev)
            if h is None:
                miss += 1  # one smeared frame: the next is matched to the last good one
                continue
            miss = 0
            H = H @ h
            H /= H[2, 2]
            if not plain_turn(H):
                break
            out.append((k, t, im, mask, H.copy()))
            prev = cur
    return got[0], out


def settle(canvas, have, im, mask, M, zone, flow):
    """The neighbour laid on the canvas and nudged until it agrees with it around `zone`. (picture, valid, error, gain)"""
    h, cw = have.shape
    ys, xs = np.where(zone)
    x0, x1, y0, y1 = max(0, xs.min() - 70), min(cw, xs.max() + 70), max(0, ys.min() - 70), min(h, ys.max() + 70)
    S = np.array([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]], np.float64)
    size = (x1 - x0, y1 - y0)
    ok = (mask == 0).astype(np.uint8) * 255

    def lay(m):
        pic = cv2.warpPerspective(im, m, size, flags=cv2.INTER_LANCZOS4)
        val = cv2.erode((cv2.warpPerspective(ok, m, size, flags=cv2.INTER_NEAREST) > 0).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        return pic, val

    part = np.clip(canvas[y0:y1, x0:x1], 0, 255).astype(np.uint8)
    seen = have[y0:y1, x0:x1]
    m = S @ M
    for _ in range(2):
        pic, val = lay(m)
        both = cv2.erode((seen & val).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        if both.sum() < 600:
            break
        ga, gb = cv2.cvtColor(part, cv2.COLOR_BGR2GRAY), cv2.cvtColor(pic, cv2.COLOR_BGR2GRAY)
        # Outside the shared part both show the base, so an edge there cannot pull the fit.
        gb = np.where(both, gb, ga).astype(np.uint8)
        d = flow.calc(gb, ga, None)
        ys, xs = np.where(both)
        pick = np.linspace(0, len(ys) - 1, min(2500, len(ys))).astype(int)
        src = np.float32(np.stack([xs[pick], ys[pick]], 1))
        fix, hit = cv2.findHomography(src, src + d[ys[pick], xs[pick]], cv2.RANSAC, 1.5)
        if fix is None or hit.mean() < 0.35 or not plain_turn(fix):
            break
        m = fix @ m
    pic, val = lay(m)
    return (x0, x1, y0, y1), pic, val


def meet(part, pic, ring):
    """How far two pictures disagree where they meet once their brightness is evened out, and that brightness gain."""
    if ring.sum() < 60:
        return 999.0, np.ones(3)
    a, b = part[ring].astype(np.float32), pic[ring].astype(np.float32)
    gain = np.clip((a.mean(0) + 1) / (b.mean(0) + 1), 0.75, 1.33)
    return float(np.abs(a - b * gain).mean()), gain


def stretched(shape, H):
    """Where laying a neighbour flat beside the frame would pull it out further than STRETCH_MAX."""
    h, w = shape[:2]
    ys, xs = np.mgrid[0:h:16, 0:w:16].astype(np.float64)
    d = H[2, 0] * xs + H[2, 1] * ys + H[2, 2]
    d = np.where(np.abs(d) < 1e-6, 1e-6, d)
    u, v = (H[0, 0] * xs + H[0, 1] * ys + H[0, 2]) / d, (H[1, 0] * xs + H[1, 1] * ys + H[1, 2]) / d
    a, b = (H[0, 0] - u * H[2, 0]) / d, (H[0, 1] - u * H[2, 1]) / d
    c, e = (H[1, 0] - v * H[2, 0]) / d, (H[1, 1] - v * H[2, 1]) / d
    q, det = a * a + b * b + c * c + e * e, a * e - b * c
    most = np.sqrt((q + np.sqrt(np.maximum(q * q - 4 * det * det, 0))) / 2)
    return cv2.resize(most.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR) > STRETCH_MAX


def worst_break(part, pic, rim, gain, rows=24) -> float:
    """The worst stretch along an upright join. A floor line or a ceiling edge that does not meet its other half
    is lost in the average of the whole join, and is the first thing a person sees."""
    off = np.abs(part.astype(np.float32) - np.clip(pic * gain, 0, 255)).mean(2) * rim
    n = np.add.reduceat(rim.sum(1), np.arange(0, rim.shape[0], rows))
    e = np.add.reduceat(off.sum(1), np.arange(0, rim.shape[0], rows))
    ok = n > rows * 8
    return float((e[ok] / n[ok]).max()) if ok.any() else 999.0


def compose(cap, rate, frames, boxes, still, at, sift):
    """One chosen moment → the photo and what went into it, or the reason it was refused."""
    first, near = follow(cap, rate, at, frames, boxes, still, sift)
    if first is None:
        return None, {"at": at, "from": [], "seam": 0, "widened": 0, "refused": "no-frame"}
    base, mask, _ = first
    h, w = base.shape[:2]
    side = w
    cw = w + 2 * side
    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    canvas = np.zeros((h, cw, 3), np.float32)
    canvas[:, side:side + w] = base
    have = np.zeros((h, cw), bool)
    have[:, side:side + w] = mask == 0
    T = np.array([[1, 0, side], [0, 1, 0], [0, 0, 1]], np.float64)
    near = [(k, t, im, np.where(stretched(im.shape, H), 255, m).astype(np.uint8), H) for k, t, im, m, H in near]
    seen = {}
    for k, t, im, m, H in near:
        v = cv2.warpPerspective(((m == 0) * 255).astype(np.uint8), T @ H, (cw, h), flags=cv2.INTER_NEAREST) > 0
        seen[k] = cv2.erode(v.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    by = {k: (t, im, m, T @ H) for k, t, im, m, H in near}
    used, worst = [], 0.0

    # 0. TikTok's compression leaves blotches that differ from frame to frame: where the closest neighbours show
    #    the same thing, their average is cleaner than any one of them. Where they differ, the frame stands alone.
    total, weight = canvas.copy(), np.ones((h, cw, 1), np.float32)
    whole = np.zeros((h, cw), bool)
    whole[:, side:side + w] = True
    for k in sorted((k for k in by if abs(k) <= 4), key=abs)[:6]:
        _, im, m, M = by[k]
        (x0, x1, y0, y1), pic, val = settle(canvas, have, im, m, M, whole, flow)
        part, p32 = canvas[y0:y1, x0:x1], pic.astype(np.float32)
        ok = val & have[y0:y1, x0:x1]
        if ok.sum() < 0.3 * w * h:
            continue
        p32 = p32 * np.clip((part[ok].mean(0) + 1) / (p32[ok].mean(0) + 1), 0.9, 1.1)
        off = cv2.GaussianBlur(np.abs(p32 - part).max(2), (0, 0), 1.5)
        trust = (np.clip(1.6 - off / 9, 0, 1) * ok)[..., None]
        total[y0:y1, x0:x1] += p32 * trust
        weight[y0:y1, x0:x1] += trust
    canvas = np.where(have[..., None], total / weight, canvas).astype(np.float32)

    # 1. What the overlays cover, one covered part at a time, from the neighbour that fits its edges best.
    hole = np.zeros((h, cw), np.uint8)
    hole[:, side:side + w] = mask
    n, lab = cv2.connectedComponents(hole)
    for c in range(1, n):
        left = lab == c
        for turn in range(7):
            if left.sum() < 12:
                break
            tries = sorted(((float((left & v).sum() / left.sum()), k) for k, v in seen.items()), key=lambda r: -min(r[0], 0.97) * 10 + abs(r[1]) * 0.05)
            best = None
            for cover, k in [r for r in tries if r[0] >= 0.1][:9]:
                t, im, m, M = by[k]
                (x0, x1, y0, y1), pic, val = settle(canvas, have, im, m, M, left, flow)
                here, known = left[y0:y1, x0:x1], have[y0:y1, x0:x1]
                take = here & val
                if take.sum() < 0.08 * left.sum():
                    continue
                ring = (cv2.dilate(take.astype(np.uint8), np.ones((21, 21), np.uint8)) > 0) & known & val
                err, gain = meet(canvas[y0:y1, x0:x1], pic, ring)
                score = err + (1 - take.sum() / left.sum()) * 10
                # Bars and tiles differ more at their edges than a wall does, for the same fit.
                ease = min(20.0, max(SEAM_MAX, 0.26 * float(canvas[y0:y1, x0:x1][ring].std()) if ring.any() else 0))
                # The last specks of a letter: still footage, held to a looser fit.
                if turn >= 2 and left.sum() < h * w * 0.004:
                    ease = SPECK_MAX
                if err <= ease and (best is None or score < best[0]):
                    best = (score, err, t, (x0, x1, y0, y1), pic, val, take, known, gain)
            if best is None:
                break
            _, err, t, (x0, x1, y0, y1), pic, val, take, known, gain = best
            mix = cv2.GaussianBlur(cv2.dilate(take.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), 3)
            mix = np.where(take, 1.0, np.where(known & val, mix, 0.0))[..., None]
            canvas[y0:y1, x0:x1] = canvas[y0:y1, x0:x1] * (1 - mix) + np.clip(pic * gain, 0, 255) * mix
            have[y0:y1, x0:x1] |= take
            left[y0:y1, x0:x1] &= ~take
            used.append(round(t, 2))
            worst = max(worst, err)

    # 2. The sides, a step at a time, from the neighbour that saw furthest and still agrees along the edge.
    sides = {}
    crisp = lambda im: cv2.Laplacian(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()
    sharp = crisp(np.clip(canvas[:, side:side + w], 0, 255).astype(np.uint8))
    clear = {k for k in by if crisp(by[k][1]) >= sharp * 0.45}  # a smeared moment never becomes part of the picture
    for name, edge, way in (("left", side, -1), ("right", side + w, 1)):
        start = edge
        for _ in range(3):
            reach = []
            for k, v in seen.items():
                if k not in clear:
                    continue
                run = v[:, :edge][:, ::-1] if way < 0 else v[:, edge:]
                reach.append((int(np.argmin(np.concatenate([run.mean(0) > 0.75, [False]]))), k))
            best = None
            for far, k in sorted(reach, reverse=True)[:14]:
                if far < w * 0.05:
                    break
                t, im, m, M = by[k]
                strip = np.zeros((h, cw), bool)
                strip[:, max(0, min(edge + way * far, edge - way * 60)):max(edge + way * far, edge - way * 60)] = True
                (x0, x1, y0, y1), pic, val = settle(canvas, have, im, m, M, strip, flow)
                known, e = have[y0:y1, x0:x1], edge - x0
                rim = np.zeros_like(known)
                rim[:, max(0, min(e, e - way * 45)):max(e, e - way * 45)] = True
                err, gain = meet(canvas[y0:y1, x0:x1], pic, rim & known & val)
                snap = worst_break(canvas[y0:y1, x0:x1], pic, rim & known & val, gain)
                if DEBUG and err <= SEAM_MAX * 0.85:
                    print(f"{at} {name} far {far} err {err:.1f} break {snap:.1f}", file=sys.stderr)
                if err <= SEAM_MAX * 0.85 and snap <= BREAK_MAX and (best is None or far - err * 10 > best[0]):
                    best = (far - err * 10, err, t, (x0, x1, y0, y1), pic, val, known, gain, far, e)
            if best is None:
                break
            _, err, t, (x0, x1, y0, y1), pic, val, known, gain, far, e = best
            cols = np.arange(known.shape[1])
            ramp = np.clip(1 + way * (cols - e) / 32, 0, 1)[None].repeat(known.shape[0], 0).astype(np.float32)
            ramp = np.where(known, ramp, 1.0) * val
            ramp = np.where(~known & (way * (cols - e) < -32)[None], 0, ramp)[..., None]
            canvas[y0:y1, x0:x1] = canvas[y0:y1, x0:x1] * (1 - ramp) + np.clip(pic * gain, 0, 255) * ramp
            have[y0:y1, x0:x1] |= ramp[..., 0] > 0.99
            edge += way * far
            used.append(round(t, 2))
            worst = max(worst, err)
        if edge != start:
            sides[name] = abs(edge - start)

    info = {"at": round(at, 2), "followed": len(near), "from": sorted(set(used)), "seam": round(worst, 1), "widened": round(sum(sides.values()) / w, 2)}
    if DEBUG:
        show = np.clip(canvas, 0, 255).astype(np.uint8)
        show[~have] = (255, 0, 255)
        cv2.imwrite(f"{DEBUG}/canvas-{at:06.2f}.jpg", show)
    rect = best_crop(have, side, w)
    if rect is None:
        return None, {**info, "refused": "covered"}
    x, y, rw, rh, shape = rect
    photo = np.clip(canvas[y:y + rh, x:x + rw], 0, 255).astype(np.uint8)
    filled = float((lab[y:y + rh, x:x + rw] > 0).mean())
    return photo, {**info, "shape": shape, "w": rw, "h": rh, "filled": round(filled, 3), "crop": [x - side, y, rw, rh]}


def best_crop(have, side, w):
    """The largest fully covered 4:3 picture, else a 3:4 upright one. Centred on the frame as far as it can be."""
    h, cw = have.shape
    miss = cv2.integral((~have).astype(np.uint8))

    def find(ratio, least):
        for rh in range(h, int(h * 0.4), -8):
            rw = int(round(rh * ratio))
            if rw < least or rw > cw:
                continue
            best = None
            for y in range(0, h - rh + 1, 8):
                if abs(y + rh / 2 - h / 2) > h * 0.15:  # all ceiling or all floor is no picture of a room
                    continue
                for x in range(0, cw - rw + 1, 8):
                    bad = miss[y + rh, x + rw] - miss[y, x + rw] - miss[y + rh, x] + miss[y, x]
                    if bad > 0:
                        continue
                    off = abs(x + rw / 2 - (side + w / 2)) / w + abs(y + rh / 2 - h * 0.52) / h
                    if best is None or off < best[0]:
                        best = (off, x, y, rw, rh)
            if best:
                return best[1:]
        return None

    wide = find(4 / 3, int(w * 0.98))
    tall = find(3 / 4, int(w * 0.8))
    if wide and (not tall or wide[2] * wide[3] >= tall[2] * tall[3] * 0.62):
        return (*wide, "wide")
    return (*tall, "tall") if tall else None


def calm(img):
    """Plain walls and floors lose the compression's blotches. Only where nothing is drawn: an edge, a tile line or
    a mark strong enough to see keeps its own pixels, so nothing in the home is hidden and nothing is added."""
    soft = img
    for _ in range(2):
        soft = cv2.bilateralFilter(soft, 0, 16, 9)
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.5)
    edge = cv2.dilate(np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0) / 8, cv2.Sobel(g, cv2.CV_32F, 0, 1) / 8), np.ones((5, 5), np.uint8))
    flat = cv2.GaussianBlur(np.clip((3.2 - edge) / 1.8, 0, 1), (0, 0), 2)[..., None]
    return np.clip(img * (1 - flat) + soft * flat, 0, 255).astype(np.uint8)


def finish(p):
    """A photographer's light: level, neutral white, open shadows. Small, bounded moves only."""
    p = calm(p)
    g = cv2.cvtColor(p, cv2.COLOR_BGR2GRAY)
    lines = cv2.createLineSegmentDetector().detect(g)[0]
    turn = 0.0
    if lines is not None:
        v = lines[:, 0]
        dx, dy = v[:, 2] - v[:, 0], v[:, 3] - v[:, 1]
        size = np.hypot(dx, dy)
        a = np.degrees(np.arctan2(dx * np.sign(dy + 1e-6), np.abs(dy)))
        ok = (np.abs(a) < 6) & (size > p.shape[0] * 0.12)
        if ok.sum() >= 5:
            m = float(np.median(a[ok]))
            if 0.4 < abs(m) < 3.5 and np.median(np.abs(a[ok] - m)) < 1.2:
                turn = m
    if turn:
        h, w = p.shape[:2]
        r = np.radians(abs(turn))
        grow = max(np.cos(r) + np.sin(r) * h / w, np.cos(r) + np.sin(r) * w / h)
        p = cv2.warpAffine(p, cv2.getRotationMatrix2D((w / 2, h / 2), -turn, grow), (w, h), flags=cv2.INTER_LANCZOS4)
    f = p.astype(np.float32)
    lab = cv2.cvtColor(p, cv2.COLOR_BGR2LAB).astype(np.float32)
    L, sat = lab[..., 0], np.hypot(lab[..., 1] - 128, lab[..., 2] - 128)
    white = (L > np.percentile(L, 60)) & (L < 250) & (sat < 22)
    if white.mean() > 0.04:
        c = f[white].mean(0)
        f *= np.clip((c.mean() / c) ** 0.7, 0.9, 1.1)
    lab = cv2.cvtColor(np.clip(f, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB)
    L = lab[..., 0].astype(np.float32)
    lo, mid, hi = np.percentile(L, [0.5, 50, 99.5])
    L = np.clip((L - lo * 0.7) * (250 / max(hi - lo * 0.7, 120)), 0, 255)
    gamma = float(np.clip(np.log(0.56) / np.log(max(mid, 20) / 255), 0.75, 1.1))
    L = 255 * (L / 255) ** gamma
    soft = cv2.createCLAHE(1.4, (6, 6)).apply(L.astype(np.uint8)).astype(np.float32)
    lab[..., 0] = np.clip(L * 0.6 + soft * 0.4, 0, 255).astype(np.uint8)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR), round(turn, 2)


def views(frames, boxes, still, most):
    """The sharpest moment of each stretch of the walk, with moments that show the same view dropped."""
    rows = []
    for i, (t, _) in enumerate(frames):
        f = img(frames, i)
        m = overlay_mask(f.shape, boxes[i], still)
        s, clip = sharpness(f, m)
        rows.append((t, i, s, clip))
    floor = np.percentile([r[2] for r in rows], 30)
    peaks = []
    for t, i, s, clip in rows:
        around = [r[2] for r in rows if abs(r[0] - t) <= 0.7]
        if s >= floor and s >= max(around) and clip < 0.45:
            peaks.append((t, i, s, clip))
    kept = []
    for p in sorted(peaks, key=lambda r: -r[2]):
        tiny = cv2.resize(cv2.GaussianBlur(cv2.cvtColor(img(frames, p[1]), cv2.COLOR_BGR2GRAY), (0, 0), 6), (24, 40)).astype(np.float32)
        tiny = (tiny - tiny.mean()) / (tiny.std() + 1e-3)
        if all((tiny * k).mean() < 0.9 for _, k in kept):
            kept.append((p, tiny))
    rows = sorted((k[0] for k in kept), key=lambda r: r[0])
    while len(rows) > most:
        gaps = [(rows[i + 1][0] - rows[i][0], min(i, i + 1, key=lambda k: rows[k][2])) for i in range(len(rows) - 1)]
        rows.pop(min(gaps)[1])
    return rows


def main():
    cmd, video, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    opt = dict(a[2:].split("=", 1) for a in sys.argv[4:] if a.startswith("--") and "=" in a)
    global DEBUG
    DEBUG = opt.get("debug", "")
    out.mkdir(parents=True, exist_ok=True)
    frames = load(video)
    if len(frames) < 12:
        print(json.dumps({"error": "no-picture"}))
        return
    cache = out / "boxes.json"
    if cache.exists():
        boxes = json.loads(cache.read_text())
    else:
        raw = out / "raw"
        raw.mkdir(exist_ok=True)
        paths = []
        for i, (_, b) in enumerate(frames):
            p = raw / f"{i:04d}.jpg"
            p.write_bytes(b.tobytes())
            paths.append(p)
        got = read_text(opt["ocr"], paths)
        boxes = [got[str(p)] for p in paths]
        cache.write_text(json.dumps(boxes))
        for p in paths:
            p.unlink()
    still = still_edges(frames)
    if cmd == "views":
        rows = views(frames, boxes, still, int(opt.get("max", 24)))
        made = []
        for k, (t, i, s, clip) in enumerate(rows):
            p = out / f"view-{k + 1:02d}.jpg"
            save(p, img(frames, i), 90)
            made.append({"n": k + 1, "t": round(t, 2), "sharp": round(s, 1), "clip": round(clip, 3), "file": str(p)})
        text = sorted({b["text"].strip() for f in boxes for b in f if b.get("conf", 0) >= 0.5 and len(b.get("text", "")) > 2})
        print(json.dumps({"frames": len(frames), "seconds": round(frames[-1][0], 1), "still": round(float(still.mean()), 3), "views": made, "text": text[:80]}))
        return
    rate = cv2.VideoCapture(video).get(cv2.CAP_PROP_FPS) or 30
    h0, w0 = img(frames, 0).shape[:2]
    frames_area = h0 * w0
    quiet = [(t, sharpness(img(frames, i), still)[0]) for i, (t, _) in enumerate(frames)]
    ats = [float(x) for x in opt["at"].split(",")]
    video = seekable(video, out, frames, rate, ats)
    local = threading.local()

    def one(job):
        k, at = job
        if not hasattr(local, "cap"):
            local.cap, local.sift = cv2.VideoCapture(video), cv2.SIFT_create(1800)
        photo, info = None, None
        here = max(q for t, q in quiet if abs(t - at) < 0.2)
        # A moment that leaves gaps: one close by shows the same view with the words in another place.
        for shift in (0, 0.5, -0.5, 1.0, -1.0):
            if abs(shift) > 0.5 and photo is not None:
                break
            if shift and max((q for t, q in quiet if abs(t - at - shift) < 0.1), default=0) < here * 0.5:
                continue
            p, i = compose(local.cap, rate, frames, boxes, still, at + shift, local.sift)
            if info is None or (p is not None and (photo is None or p.size > photo.size * 1.15)):
                photo, info = p, i
            if photo is not None and photo.shape[0] * photo.shape[1] >= 0.55 * frames_area:
                break
        if photo is not None:
            photo, info["turned"] = finish(photo)
            p = out / f"clean-{k + 1:02d}.png"
            save(p, photo)
            info["file"] = str(p)
            # What the photo is judged against: the frame it was made from, which may be a second from the one asked for.
            near = min(range(len(frames)), key=lambda i: abs(frames[i][0] - info["at"]))
            info["frame"] = str(out / f"frame-{k + 1:02d}.jpg")
            save(info["frame"], img(frames, near), 92)
        return info

    # Two at a time: OpenCV works outside Python's lock, and more would crowd the Mac's other jobs.
    with ThreadPoolExecutor(2) as pool:
        made = list(pool.map(one, enumerate(ats)))
    (out / "seek.mp4").unlink(missing_ok=True)
    print(json.dumps({"photos": made}))


main()
