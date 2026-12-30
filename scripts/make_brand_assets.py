#!/usr/bin/env python3
"""Rebuild the plugin icon and the detail illustration from current assets.

Usage:
  python3 scripts/make_brand_assets.py

Reads web/assets/avatar.png and web/assets/pet/idle-still.png, then writes
icon.png and docs/preview.svg. Run this after swapping the character palette
so the icon and the illustration stay in sync with the pet.
"""

from __future__ import annotations

import base64
import io
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


def make_icon() -> None:
    size = 256
    icon = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(icon)
    for y in range(size):
        t = y / (size - 1)
        r = int(255 * (1 - t) + 244 * t)
        g = int(225 * (1 - t) + 127 * t)
        b = int(239 * (1 - t) + 183 * t)
        draw.line([(0, y), (size, y)], fill=(r, g, b, 255))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=62, fill=255)
    icon.putalpha(mask)
    draw = ImageDraw.Draw(icon)
    for radius, alpha in [(98, 40), (88, 70)]:
        layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse(
            [size / 2 - radius, 28, size / 2 + radius, 28 + 2 * radius],
            fill=(255, 255, 255, alpha),
        )
        icon = Image.alpha_composite(icon, layer)
    avatar = Image.open(ROOT / "web" / "assets" / "avatar.png").convert("RGBA").resize(
        (170, 170), Image.Resampling.LANCZOS
    )
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(ring).ellipse([40, 44, 216, 220], fill=(255, 255, 255, 255))
    icon = Image.alpha_composite(icon, ring)
    avatar_mask = Image.new("L", (170, 170), 0)
    ImageDraw.Draw(avatar_mask).ellipse([0, 0, 169, 169], fill=255)
    avatar_layer = Image.new("RGBA", (170, 170), (0, 0, 0, 0))
    avatar_layer.paste(
        avatar,
        (0, 0),
        ImageChops.multiply(avatar_mask, avatar.getchannel("A")),
    )
    icon.alpha_composite(avatar_layer, (43, 47))
    draw = ImageDraw.Draw(icon)

    def heart(draw: ImageDraw.ImageDraw, cx: float, cy: float, heart_size: float, fill: tuple[int, int, int, int]) -> None:
        pts = [
            (cx, cy + heart_size * 0.28),
            (cx - heart_size * 0.50, cy - heart_size * 0.12),
            (cx - heart_size * 0.34, cy - heart_size * 0.42),
            (cx, cy - heart_size * 0.22),
            (cx + heart_size * 0.34, cy - heart_size * 0.42),
            (cx + heart_size * 0.50, cy - heart_size * 0.12),
        ]
        draw.polygon(pts, fill=fill)

    heart(draw, 208, 68, 34, (255, 255, 255, 245))
    heart(draw, 50, 196, 24, (255, 255, 255, 220))
    icon.save(ROOT / "icon.png")


def make_preview() -> None:
    still = Image.open(ROOT / "web" / "assets" / "pet" / "idle-still.png").convert("RGBA")
    buf = io.BytesIO()
    still.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4f9"/><stop offset="0.55" stop-color="#ffe4f0"/><stop offset="1" stop-color="#ffd4e8"/></linearGradient>
    <linearGradient id="rose" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f694c0"/><stop offset="1" stop-color="#e25d99"/></linearGradient>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#cf7a9f" flood-opacity="0.22"/></filter>
    <filter id="floor" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="9"/></filter>
    <clipPath id="frame"><rect width="640" height="360" rx="28"/></clipPath>
  </defs>
  <g clip-path="url(#frame)">
    <rect width="640" height="360" fill="url(#bg)"/>
    <circle cx="566" cy="52" r="92" fill="#ffffff" opacity="0.26"/>
    <circle cx="70" cy="330" r="120" fill="#ffffff" opacity="0.22"/>
    <circle cx="598" cy="320" r="58" fill="#f7a6c9" opacity="0.22"/>
    <g filter="url(#soft)">
      <rect x="38" y="46" width="278" height="104" rx="26" fill="#fffbfd" stroke="#f2a8c9" stroke-width="1.6"/>
      <path d="M264 150 Q270 167 290 156 L288 152 Z" fill="#fffbfd" stroke="#f2a8c9" stroke-width="1.6" stroke-linejoin="round"/>
    </g>
    <circle cx="62" cy="72" r="5" fill="#ea6da3"/>
    <rect x="76" y="66" width="116" height="10" rx="5" fill="#a8567b" opacity="0.82"/>
    <rect x="228" y="60" width="66" height="20" rx="10" fill="#ffe0ed"/>
    <rect x="242" y="67" width="38" height="6" rx="3" fill="#ea6da3" opacity="0.85"/>
    <rect x="62" y="96" width="220" height="8" rx="4" fill="#8e6078" opacity="0.5"/>
    <rect x="62" y="114" width="164" height="8" rx="4" fill="#ab8195" opacity="0.38"/>
    <rect x="60" y="132" width="230" height="4" rx="2" fill="#f5c9dd" opacity="0.8"/>
    <g filter="url(#soft)">
      <rect x="64" y="178" width="242" height="72" rx="22" fill="#fffbfd" stroke="#efc894" stroke-width="1.6"/>
    </g>
    <circle cx="86" cy="202" r="5" fill="#d99a42"/>
    <rect x="100" y="197" width="86" height="9" rx="4.5" fill="#a36738" opacity="0.72"/>
    <rect x="228" y="190" width="58" height="19" rx="9.5" fill="#fff0d5"/>
    <rect x="242" y="196" width="30" height="6" rx="3" fill="#d99a42" opacity="0.9"/>
    <rect x="86" y="220" width="176" height="8" rx="4" fill="#9b7587" opacity="0.42"/>
    <g filter="url(#soft)">
      <rect x="470" y="30" width="128" height="38" rx="19" fill="url(#rose)"/>
      <path d="M572 43 L583 49 L572 55" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="492" y="46" width="66" height="7" rx="3.5" fill="#ffffff" opacity="0.95"/>
    </g>
    <ellipse cx="452" cy="330" rx="132" ry="22" fill="#ef8ab4" opacity="0.26" filter="url(#floor)"/>
    <image x="310" y="52" width="276" height="230" href="data:image/png;base64,{b64}" preserveAspectRatio="xMidYMax meet"/>
    <path d="M366 74 c6 -12 22 -6 18 6 c-3 9 -18 18 -18 18 s-15 -9 -18 -18 c-4 -12 12 -18 18 -6 z" fill="#f17aaf" opacity="0.92"/>
    <path d="M562 160 c4 -8 15 -4 12 4 c-2 6 -12 12 -12 12 s-10 -6 -12 -12 c-3 -8 8 -12 12 -4 z" fill="#f695bf" opacity="0.8"/>
    <path d="M542 104 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 z" fill="#ffffff" opacity="0.85"/>
    <path d="M300 58 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 z" fill="#ffffff" opacity="0.8"/>
  </g>
</svg>
'''
    (ROOT / "docs" / "preview.svg").write_text(svg, encoding="utf-8")


def main() -> None:
    make_icon()
    make_preview()
    print("wrote icon.png and docs/preview.svg")


if __name__ == "__main__":
    main()
