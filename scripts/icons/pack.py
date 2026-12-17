"""Frames from tab-icons.py -> one strip per icon plus its two resting stills.

  python3 scripts/icons/pack.py <framesdir> public/icons/category
"""
import glob, os, sys
from PIL import Image

src, dst = sys.argv[1:3]
os.makedirs(dst, exist_ok=True)
for d in sorted(glob.glob(src + "/*/")):
    name = os.path.basename(d[:-1])
    fs = [Image.open(f) for f in sorted(glob.glob(d + "*.png"))]
    w, h = fs[0].size
    strip = Image.new("RGBA", (w * len(fs), h))
    for i, f in enumerate(fs):
        strip.paste(f, (i * w, 0))
    strip.save(f"{dst}/{name}-strip.webp", quality=82, method=6)
    fs[0].save(f"{dst}/{name}.webp", quality=90, method=6)
    fs[-1].save(f"{dst}/{name}-on.webp", quality=90, method=6)
    print(name, len(fs), w, os.path.getsize(f"{dst}/{name}-strip.webp") // 1024, "KB")
