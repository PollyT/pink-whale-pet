#!/usr/bin/env python3
"""Build the pink animation set used by Pink Whale Pet.

Source: the MIT-licensed whale-maid clips in dsh-dafeiyu 0.1.23
(https://unpkg.com/dsh-dafeiyu@0.1.23/assets/pet/). The frames are
recolored to a pink-haired maid with pink accents and re-encoded; see
ASSET_LICENSE.md for provenance and notices.

Usage:
  PINK_WHALE_FRAMES=/path/to/flat-frames python3 scripts/recolor_assets.py
  python3 scripts/recolor_assets.py --download

The flat frame cache uses names such as idle_idle_001.webp and
working_working_120.webp. --download fills that cache from the pinned package.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("PINK_WHALE_OUT", ROOT / "web" / "assets" / "pet"))
AVATAR = Path(os.environ.get("PINK_WHALE_AVATAR", ROOT / "web" / "assets" / "avatar.png"))
CLIPS = ("idle", "thinking", "working", "waiting", "success", "error")
SOURCE = "https://unpkg.com/dsh-dafeiyu@0.1.23"


def download_frames(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(SOURCE + "/assets/pet/?meta", timeout=30) as response:
        meta = json.load(response)

    def fetch(path: str) -> int:
        name = path.split("/")[-2] + "_" + path.split("/")[-1]
        out = target / name
        if out.exists() and out.stat().st_size > 1000:
            return out.stat().st_size
        url = SOURCE + path
        last_error: Exception | None = None
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=25) as response:
                    data = response.read()
                out.write_bytes(data)
                return len(data)
            except Exception as error:  # noqa: BLE001 - retried then reported
                last_error = error
                time.sleep(0.5)
        raise RuntimeError(f"failed to download {path}: {last_error}")

    paths = [f["path"] for f in meta["files"] if f["path"].split("/")[3] in CLIPS]
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        list(pool.map(fetch, paths))
    print(f"cached {len(paths)} source frames in {target}")


def pinkify(image: Image.Image) -> Image.Image:
    image = image.convert("RGBA")
    hsv = np.asarray(image.convert("RGB").convert("HSV"), dtype=np.float32) / 255.0
    hue = hsv[:, :, 0] * 360.0
    saturation = hsv[:, :, 1]
    value = hsv[:, :, 2]
    # Turn only the cool blue hair, bows, outfit, whale accents and eyes into
    # the pink palette. Greens (the original tool icons) and skin stay untouched.
    mask = (hue > 185) & (hue < 292) & (saturation > 0.08)
    position = np.clip((hue - 195) / (285 - 195), 0, 1)
    next_hue = hsv[:, :, 0].copy()
    next_saturation = saturation.copy()
    next_value = value.copy()
    next_hue[mask] = ((295 + position * 47) / 360)[mask]
    next_saturation[mask] = np.clip(saturation[mask] * 0.8, 0, 1)
    next_value[mask] = np.clip(value[mask] * 0.8 + 0.24, 0, 0.96)
    merged = np.stack([next_hue, next_saturation, next_value], axis=2)
    recolored = Image.fromarray((merged * 255).astype("uint8"), "HSV").convert("RGB").convert("RGBA")
    recolored.putalpha(image.getchannel("A"))
    return recolored


def _components(mask: np.ndarray) -> list[list[tuple[int, int]]]:
    height, width = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    parts: list[list[tuple[int, int]]] = []
    for start_y, start_x in zip(*np.where(mask)):
        if seen[start_y, start_x]:
            continue
        stack = [(int(start_y), int(start_x))]
        seen[start_y, start_x] = True
        part: list[tuple[int, int]] = []
        while stack:
            y, x = stack.pop()
            part.append((y, x))
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        parts.append(part)
    return parts


def _working_pad_mask(pixels: np.ndarray) -> np.ndarray:
    """Green notepad interior on the rightmost working bubble, if its outline is closed."""
    hsv = np.asarray(Image.fromarray(pixels).convert("RGB").convert("HSV"))
    hue = hsv[:, :, 0].astype(np.float32) / 255 * 360
    saturation = hsv[:, :, 1] / 255
    value = hsv[:, :, 2] / 255
    alpha = pixels[:, :, 3]
    x0, x1, y0, y1 = 245, 345, 0, 110
    region = (slice(y0, y1), slice(x0, x1))
    rh, rs, rv, ra = hue[region], saturation[region], value[region], alpha[region]
    pad = np.zeros(alpha.shape, dtype=bool)
    for part in _components((rv > 0.55) & (ra > 20)):
        if not 30 <= len(part) <= 900:
            continue
        green_ratio = sum(1 for y, x in part if 85 < rh[y, x] < 165 and rs[y, x] > 0.07) / len(part)
        if green_ratio >= 0.5:
            for y, x in part:
                pad[y0 + y, x0 + x] = True
    return pad


def _scaled_mask(mask: np.ndarray, scale: float, center: tuple[float, float] = (303.0, 61.0)) -> np.ndarray:
    height, width = mask.shape
    yy, xx = np.indices(mask.shape)
    source_x = np.round(center[0] + (xx + 0.5 - center[0]) / scale - 0.5).astype(int)
    source_y = np.round(center[1] + (yy + 0.5 - center[1]) / scale - 0.5).astype(int)
    inside = (source_x >= 0) & (source_x < width) & (source_y >= 0) & (source_y < height)
    scaled = np.zeros(mask.shape, dtype=bool)
    scaled[inside] = mask[source_y[inside], source_x[inside]]
    return scaled


def _pink_working_bubbles(path: Path) -> None:
    """Recolour the green tool-bubble backgrounds in the encoded working clip.

    The upstream 2D icons include a green notepad on the right; its interior is
    protected with a small component mask so only the three circle backgrounds
    become baby pink. The clip is processed after encoding because Pillow's WebP
    encoder coalesces a few identical source frames (241 source -> 231 stored).
    The frame indices and pop-in scales below refer to the pinned source clip.
    """
    image = Image.open(path)
    frames: list[Image.Image] = []
    for index in range(image.n_frames):
        image.seek(index)
        frames.append(image.convert("RGBA").copy())
    if len(frames) != 231:
        raise RuntimeError(f"working clip frames changed: {len(frames)} (expected 231)")

    canonical_pad = _working_pad_mask(np.asarray(frames[120]))
    pop_scale = {70: 0.70, 71: 0.79, 72: 0.79, 73: 0.97, 74: 1.0}
    recolored: list[Image.Image] = []
    for index, frame in enumerate(frames):
        pixels = np.asarray(frame)
        if not 68 <= index <= 181:
            recolored.append(frame)
            continue
        if index in pop_scale:
            protect = _scaled_mask(canonical_pad, pop_scale[index])
        elif 75 <= index <= 167:
            protect = _working_pad_mask(pixels)
            if not protect.any():
                protect = canonical_pad
        elif index in (168, 169):
            protect = canonical_pad
        else:
            protect = np.zeros(pixels.shape[:2], dtype=bool)

        hsv = np.asarray(frame.convert("RGB").convert("HSV"))
        hue = hsv[:, :, 0].astype(np.float32) / 255 * 360
        saturation = hsv[:, :, 1] / 255
        value = hsv[:, :, 2] / 255
        alpha = pixels[:, :, 3]
        yy, xx = np.indices(alpha.shape)
        target = (
            (hue > 70) & (hue < 180) & (saturation > 0.02)
            & (alpha > 0) & (yy < 110) & (xx >= 70) & (xx < 350)
            & ~protect
        )
        new_hue = np.full(hue.shape, 337 / 360, dtype=np.float32)
        new_saturation = np.clip(saturation * 1.9 + 0.03, 0, 0.35)
        new_value = np.clip(value * 0.30 + 0.74, 0, 0.985)
        tinted = np.asarray(
            Image.fromarray((np.stack([new_hue, new_saturation, new_value], axis=2) * 255).astype("uint8"), "HSV")
            .convert("RGB")
        )
        out = pixels.copy()
        out[target, :3] = tinted[target]
        recolored.append(Image.fromarray(out, "RGBA"))

    temp = path.with_name(path.stem + ".tint.webp")
    recolored[0].save(
        temp,
        save_all=True,
        append_images=recolored[1:],
        duration=42,
        loop=0,
        quality=90,
        method=4,
        background=(0, 0, 0, 0),
    )
    os.replace(temp, path)


def build(frames: Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for clip in CLIPS:
        files = sorted(frames.glob(f"{clip}_{clip}_*.webp"))
        if not files:
            raise SystemExit(f"no frames found for {clip} in {frames}")
        started = time.time()
        images = [pinkify(Image.open(file)) for file in files]
        if clip == "thinking":
            # The upstream loop floats a cluster of multicolored orbs (purple,
            # cyan, yellow, green) from frames 100–203. They read as constant
            # purple flashing beside the pink-haired character, so skip that
            # stretch while keeping the thinking pose, question mark, blink,
            # smile and return to idle.
            images = [image for index, image in enumerate(images)
                      if not 100 <= index <= 203]
        path = OUT / f"{clip}.webp"
        images[0].save(
            path,
            save_all=True,
            append_images=images[1:],
            duration=42,
            loop=0,
            quality=80,
            method=4,
            background=(0, 0, 0, 0),
        )
        images[0].save(OUT / f"{clip}-still.png")
        if clip == "working":
            _pink_working_bubbles(path)
        print(f"{clip}: {len(images)} frames, {path.stat().st_size / 1e6:.2f} MB, {time.time() - started:.1f}s")

    source = Image.open(OUT / "idle-still.png").convert("RGBA")
    source.crop((118, 52, 302, 236)).resize((128, 128), Image.Resampling.LANCZOS).save(AVATAR)
    print(f"wrote {AVATAR}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frames-dir", default=os.environ.get("PINK_WHALE_FRAMES", "/tmp/pink-whale-frames"))
    parser.add_argument("--download", action="store_true", help="populate the frame cache from the pinned package first")
    args = parser.parse_args()
    frames = Path(args.frames_dir).expanduser().resolve()
    if args.download:
        download_frames(frames)
    build(frames)
    return 0


if __name__ == "__main__":
    sys.exit(main())
