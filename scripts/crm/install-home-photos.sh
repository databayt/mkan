#!/usr/bin/env bash
# The photo tools of `pnpm tt:photos`: OpenCV in its own folder under .data (git-ignored). Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.data"
[ -x home-photos-venv/bin/python ] || uv venv -q --python 3.12 home-photos-venv
uv pip install -q --python home-photos-venv/bin/python 'opencv-python-headless==4.12.0.88' 'numpy<2.3'
home-photos-venv/bin/python -c 'import cv2, numpy; print("ready: OpenCV", cv2.__version__)'

# LightCraft's command line (storytold, Apache-2.0) for `--engine=2`. A fixed version, checked against the maker's sums and signature.
LC_V=0.23.0
LC_HOME="$HOME/.local/share/lightcraft-cli"
if [ "$("$LC_HOME/lightcraft-cli" --version 2>/dev/null)" != "lightcraft-cli $LC_V" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  zip="lightcraft-cli-$LC_V-macos-universal"
  gh release download "v$LC_V" -R storytold/lightcraft -p "$zip.zip" -p SHA256SUMS.txt -D "$tmp"
  (cd "$tmp" && grep " .*$zip.zip\$" SHA256SUMS.txt | shasum -a 256 -c - >/dev/null)
  unzip -q "$tmp/$zip.zip" -d "$tmp"
  codesign --verify --strict "$tmp/$zip/lightcraft-cli"
  signed="$(codesign -dv "$tmp/$zip/lightcraft-cli" 2>&1)" # captured first: grep -q on the pipe ends it early
  [[ "$signed" == *TeamIdentifier=DJ6XS33FX8* ]] || { echo "LightCraft is not signed by its maker" >&2; exit 1; }
  mkdir -p "$LC_HOME"
  ditto "$tmp/$zip" "$LC_HOME"
fi
echo "ready: $("$LC_HOME/lightcraft-cli" --version)"
