#!/usr/bin/env bash
# The photo tools of `pnpm tt:photos`: OpenCV in its own folder under .data (git-ignored). Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.data"
[ -x home-photos-venv/bin/python ] || uv venv -q --python 3.12 home-photos-venv
uv pip install -q --python home-photos-venv/bin/python 'opencv-python-headless==4.12.0.88' 'numpy<2.3'
home-photos-venv/bin/python -c 'import cv2, numpy; print("ready: OpenCV", cv2.__version__)'
